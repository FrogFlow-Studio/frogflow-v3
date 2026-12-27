import type { AiAsk, AiReply } from "../ai/ask";
import { SYSTEM } from "../engine/i18n";
import type {
  BotStore,
  Commit,
  Conversation,
  Invoice,
  Job,
  OutMessage,
  OwnerNote,
  Outbox,
  Row,
  ServiceCall,
  ServiceResult,
} from "../engine";
import { DROPPED } from "../engine/blocks/rows";

/** Хранилище в памяти с той же условной записью, что и настоящее. */
export class MemoryStore implements BotStore {
  conversations = new Map<string, Conversation>();
  tables = new Map<string, Row[]>();
  claims = new Map<string, string>();
  jobs = new Map<string, Job>();
  seqs = new Map<string, number>();

  constructor(seed: Record<string, Row[]> = {}) {
    for (const [t, rows] of Object.entries(seed))
      this.tables.set(
        t,
        rows.map((r) => ({ ...r })),
      );
  }

  /** Как настоящая база: всё или ничего, по версии разговора. */
  async commit(c: Commit) {
    if (!(await this.saveConversation(c.conv, c.expectedRev))) return false;
    for (const { table, row } of c.rows) await this.insertRow(table, row);
    for (const u of c.updates)
      for (const row of this.tables.get(u.table) ?? [])
        if (row.id === u.id) Object.assign(row, u.set);
    for (const j of c.jobs) await (j.op === "put" ? this.putJob(j.job) : this.cancelJob(j.key));
    return true;
  }

  async listRecords(table: string, page: { offset: number; limit: number }) {
    return (this.tables.get(table) ?? [])
      .map((row, i) => ({ id: String(i + 1), row: { ...row } }))
      .filter((r) => !r.row[DROPPED])
      .slice(page.offset, page.offset + page.limit);
  }

  async getRecord(table: string, recordId: string) {
    const row = (this.tables.get(table) ?? [])[Number(recordId) - 1];
    return row && !row[DROPPED] ? { ...row } : null;
  }

  async findRows(table: string, id: string) {
    return (await this.listRows(table)).filter((r) => r.id === id && !r[DROPPED]);
  }

  async ownerOf(key: string) {
    return this.claims.get(key) ?? null;
  }

  async restoreJob(job: Job) {
    if (!this.jobs.has(job.key)) this.jobs.set(job.key, { ...job });
  }

  async getConversation(chatId: string) {
    const c = this.conversations.get(chatId);
    return c ? structuredClone(c) : null;
  }

  async saveConversation(conv: Conversation, expectedRev: number | null) {
    const current = this.conversations.get(conv.chatId);
    if ((current?.rev ?? null) !== expectedRev) return false;
    this.conversations.set(conv.chatId, structuredClone(conv));
    return true;
  }

  async listRows(table: string) {
    return (this.tables.get(table) ?? []).map((r) => ({ ...r }));
  }

  async claim(key: string, owner: string) {
    const holder = this.claims.get(key);
    if (holder === undefined) {
      this.claims.set(key, owner);
      return "claimed" as const;
    }
    return holder === owner ? ("mine" as const) : ("taken" as const);
  }

  async release(key: string, owner: string) {
    if (this.claims.get(key) === owner) this.claims.delete(key);
  }

  async claimedKeys(prefix: string) {
    return new Set([...this.claims.keys()].filter((k) => k.startsWith(prefix)));
  }

  async nextSeq(name: string) {
    const n = (this.seqs.get(name) ?? 0) + 1;
    this.seqs.set(name, n);
    return n;
  }

  async putJob(job: Job) {
    this.jobs.set(job.key, { ...job });
  }

  async cancelJob(key: string) {
    this.jobs.delete(key);
  }

  async dueJobs(now: string, limit: number, prefix?: string) {
    return [...this.jobs.values()]
      .filter(
        (j) => j.at <= now && (prefix ? j.key.startsWith(prefix) : !/^(test|mail):/.test(j.key)),
      )
      .sort((a, b) => (a.at === b.at ? a.key.localeCompare(b.key) : a.at.localeCompare(b.at)))
      .slice(0, limit)
      .map((j) => ({ ...j }));
  }

  async takeJob(key: string, at: string) {
    const j = this.jobs.get(key);
    if (!j || j.at !== at) return false;
    this.jobs.delete(key);
    return true;
  }

  async insertRow(table: string, row: Row) {
    const rows = this.tables.get(table) ?? [];
    rows.push({ ...row });
    this.tables.set(table, rows);
  }
}

export class MemoryOutbox implements Outbox {
  sent: OutMessage[] = [];
  /** Номера сообщений, как их раздал бы Telegram; правка номера не меняет. */
  private ids = new Map<OutMessage, number>();
  private lastId = 0;
  idOf(msg: OutMessage): number | undefined {
    return this.ids.get(msg);
  }

  ownerNotes: string[] = [];

  polls = 0;
  async send(msg: OutMessage) {
    this.sent.push(msg);
    const id = msg.edit?.id ?? ++this.lastId;
    this.ids.set(msg, id);
    return { ids: [id], ...(msg.poll ? { pollId: `poll${++this.polls}` } : {}) };
  }

  /** Сообщения, которые бот удалил сам по сроку. */
  erased: Array<{ chatId: string; ids: number[] }> = [];
  async erase(chatId: string, ids: number[]) {
    this.erased.push({ chatId, ids });
  }

  /** Записки целиком; ownerNotes — только тексты. */
  ownerMessages: OwnerNote[] = [];
  async notifyOwner(note: OwnerNote) {
    this.ownerMessages.push(note);
    this.ownerNotes.push(note.text);
  }

  invites: Array<{ channel: string; name: string; expireAt?: string; link: string }> = [];
  /** Для тестов: Telegram отказывает в ссылке (бот не админ канала). */
  failInvites = false;

  calls: ServiceCall[] = [];
  /** Что ответит чужой сервис. В пробе наружу ничего не уходит: ответ пустой. */
  service: (call: ServiceCall) => ServiceResult | Promise<ServiceResult> = () => ({
    ok: true,
    body: "{}",
  });
  asks: AiAsk[] = [];
  /** Ответ ИИ. Проба модель не зовёт: на вопрос отвечает образец, остальное ИИ «не понял». */
  ai: (ask: AiAsk) => AiReply | Promise<AiReply> = (ask) =>
    ask.job === "answer"
      ? { ok: true, text: SYSTEM.aiSample[ask.lang] ?? SYSTEM.aiSample.ru }
      : { ok: false, why: "unsure" };
  async askAi(ask: AiAsk) {
    this.asks.push(ask);
    return this.ai(ask);
  }

  async callService(call: ServiceCall) {
    this.calls.push(call);
    return this.service(call);
  }

  removed: Array<{ channel: string; userId: string }> = [];
  failRemove = false;
  async removeMember(channel: string, userId: string) {
    if (this.failRemove) throw new Error("CHAT_ADMIN_REQUIRED");
    this.removed.push({ channel, userId });
  }

  /** Подписан ли гость на канал: в пробе да, иначе разговор на этом шаге встал бы. */
  member: (channel: string, userId: string) => boolean | null = () => true;
  async isMember(channel: string, userId: string) {
    return this.member(channel, userId);
  }

  approved: Array<{ channel: string; userId: string; approve: boolean }> = [];
  failApprove = false;
  async answerJoin(channel: string, userId: string, approve: boolean) {
    if (this.failApprove) throw new Error("CHAT_ADMIN_REQUIRED");
    this.approved.push({ channel, userId, approve });
  }

  invoices: Invoice[] = [];
  async sendInvoice(inv: Invoice) {
    this.invoices.push(inv);
  }

  async createInvite(channel: string, opts: { name: string; expireAt?: string }) {
    if (this.failInvites) throw new Error("CHAT_ADMIN_REQUIRED");
    const link = `https://t.me/+inv${this.invites.length + 1}`;
    this.invites.push({ channel, ...opts, link });
    return link;
  }
}
