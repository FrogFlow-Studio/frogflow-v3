import { useState } from "react";
import {
  addEvent,
  addGroupAnswer,
  removeEvent,
  removeGroupAnswer,
  setEvent,
  setGroupAnswer,
  setHumanCheck,
  setJoin,
  setWelcome,
} from "@/core/builder/build/triggers";
import type { VarInfo } from "@/core/builder/build/vars";
import type { BotSpec, Lang, LocalText } from "@/core/builder/spec";
import { StepSelect } from "./buttons";
import { LangTabs, VarText } from "./fields";
import { Fold, Line, Small, type PanelProps } from "./logic";
import type { Screen } from "./shared";

/** Что будит бота само: событие с сайта, заявка в закрытый канал, жизнь группы. */
export function TriggerFolds(p: PanelProps) {
  return (
    <>
      <Events {...p} />
      <Join {...p} />
      <Group {...p} />
    </>
  );
}

function Events({ s, spec, onChange, onSelect }: PanelProps) {
  const [code, setCode] = useState("");
  const add = () => {
    const made = addEvent(spec, code, null);
    onChange(made?.spec ?? null, s.t("builder.eventBad"));
    if (!made) return;
    setCode("");
    onSelect(made.go);
  };
  return (
    <Fold title={s.t("builder.events")}>
      <p className="text-xs text-muted">{s.t("builder.eventsHint")}</p>
      {(spec.events ?? []).map((e, i) => (
        <div key={i} className="space-y-2 rounded-md border border-line p-3">
          <label className="block text-xs text-muted">
            {s.t("builder.eventCode")}
            <Line
              label={`${s.t("builder.eventCode")}: ${e.code}`}
              value={e.code}
              max={40}
              auto={false}
              onSave={(v) => onChange(setEvent(spec, i, { code: v }), s.t("builder.eventBad"))}
            />
          </label>
          <StepSelect
            s={s}
            spec={spec}
            label={s.t("builder.linkGo")}
            value={e.go}
            optional={false}
            onChange={(go) => (go ? onChange(setEvent(spec, i, { go })) : undefined)}
          />
          <label className="block text-xs text-muted">
            {s.t("builder.eventFields")}
            <Line
              label={`${s.t("builder.eventFields")}: ${e.code}`}
              value={(e.fields ?? []).join(", ")}
              auto={false}
              onSave={(v) =>
                onChange(setEvent(spec, i, { fields: v }), s.t("builder.eventFieldsBad"))
              }
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <Small onClick={() => onSelect(e.go)}>{s.t("builder.openStep")}</Small>
            <Small danger onClick={() => onChange(removeEvent(spec, i))}>
              {s.t("builder.drop")}
            </Small>
          </div>
        </div>
      ))}
      <div className="flex gap-2">
        <input
          className="input"
          autoCapitalize="none"
          maxLength={40}
          aria-label={s.t("builder.eventNew")}
          placeholder={s.t("builder.eventNew")}
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
        <button
          type="button"
          className="btn-secondary shrink-0 text-xs"
          disabled={!code.trim()}
          onClick={add}
        >
          {s.t("builder.eventAdd")}
        </button>
      </div>
    </Fold>
  );
}

function Join({ s, spec, onChange, onSelect }: PanelProps) {
  return (
    <Fold title={s.t("builder.join")}>
      <p className="text-xs text-muted">{s.t("builder.joinHint")}</p>
      <Check
        label={s.t("builder.joinOn")}
        on={Boolean(spec.join)}
        onChange={(on) => {
          const next = setJoin(spec, on ? true : null);
          onChange(next);
          if (on && next?.join) onSelect(next.join.go);
        }}
      />
      {spec.join ? (
        <>
          <StepSelect
            s={s}
            spec={spec}
            label={s.t("builder.linkGo")}
            value={spec.join.go}
            optional={false}
            onChange={(to) => (to ? onChange(setJoin(spec, to)) : undefined)}
          />
          <Small onClick={() => onSelect(spec.join!.go)}>{s.t("builder.openStep")}</Small>
        </>
      ) : null}
    </Fold>
  );
}

function Group({ s, spec, onChange }: PanelProps) {
  const [phrase, setPhrase] = useState("");
  const [reply, setReply] = useState("");
  const { welcome, check, answers = [] } = spec.group ?? {};
  return (
    <Fold title={s.t("builder.group")}>
      <p className="text-xs text-muted">{s.t("builder.groupHint")}</p>
      <Check
        label={s.t("builder.groupWelcome")}
        on={Boolean(welcome)}
        onChange={(on) => onChange(setWelcome(spec, on || null))}
      />
      {welcome ? (
        <>
          <GroupText
            s={s}
            spec={spec}
            label={s.t("builder.groupWelcomeText")}
            value={welcome}
            onChange={(text) => onChange(setWelcome(spec, text))}
          />
          <Check
            label={s.t("builder.groupCheck")}
            hint={s.t("builder.groupCheckHint")}
            on={Boolean(check)}
            onChange={(on) => onChange(setHumanCheck(spec, on))}
          />
        </>
      ) : null}
      <h3 className="border-t border-line pt-3 text-sm font-medium">
        {s.t("builder.groupAnswers")}
      </h3>
      {answers.map((a, i) => (
        <div key={i} className="space-y-2 rounded-md border border-line p-3">
          <Line
            label={s.t("builder.wordsAny")}
            value={a.any.join(", ")}
            onSave={(v) =>
              onChange(setGroupAnswer(spec, i, { phrases: v }), s.t("builder.wordsBad"))
            }
          />
          <GroupText
            s={s}
            spec={spec}
            label={s.t("builder.groupAnswer", { n: i + 1 })}
            value={a.text}
            onChange={(text) => onChange(setGroupAnswer(spec, i, { text }))}
          />
          <Small danger onClick={() => onChange(removeGroupAnswer(spec, i))}>
            {s.t("builder.drop")}
          </Small>
        </div>
      ))}
      <div className="space-y-2">
        <input
          className="input"
          aria-label={s.t("builder.groupWords")}
          placeholder={s.t("builder.groupWords")}
          value={phrase}
          onChange={(e) => setPhrase(e.target.value)}
        />
        <textarea
          className="input min-h-16"
          maxLength={1000}
          aria-label={s.t("builder.groupReply")}
          placeholder={s.t("builder.groupReply")}
          value={reply}
          onChange={(e) => setReply(e.target.value)}
        />
        <button
          type="button"
          className="btn-secondary text-xs"
          disabled={!phrase.trim() || !reply.trim()}
          onClick={() => {
            const next = addGroupAnswer(spec, phrase, reply);
            onChange(next, s.t("builder.wordsBad"));
            if (!next) return;
            setPhrase("");
            setReply("");
          }}
        >
          {s.t("builder.groupAnswerAdd")}
        </button>
        {spec.bot.languages.length > 1 ? (
          <p className="text-xs text-muted">{s.t("builder.groupLangHint")}</p>
        ) : null}
      </div>
    </Fold>
  );
}

/** В группе бот знает о человеке только имя. */
const NAME: VarInfo[] = [
  { ref: "user.name", kind: "text", from: null, label: null, key: "user.name" },
];

function GroupText({
  s,
  spec,
  label,
  value,
  onChange,
}: {
  s: Screen;
  spec: BotSpec;
  label: string;
  value: LocalText;
  onChange: (next: LocalText) => void;
}) {
  const [picked, setPicked] = useState<Lang>(spec.bot.defaultLanguage);
  const lang = spec.bot.languages.includes(picked) ? picked : spec.bot.defaultLanguage;
  return (
    <div className="space-y-2">
      <LangTabs
        spec={spec}
        lang={lang}
        setLang={setPicked}
        blank={new Set(spec.bot.languages.filter((l) => !value[l]?.trim()))}
      />
      <VarText
        s={s}
        spec={spec}
        label={label}
        value={value[lang] ?? ""}
        vars={NAME}
        long
        rich
        onChange={(v) => onChange({ ...value, [lang]: v })}
      />
    </div>
  );
}

function Check({
  label,
  hint,
  on,
  onChange,
}: {
  label: string;
  hint?: string;
  on: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <label className="flex items-start gap-2 text-sm">
      <input
        type="checkbox"
        className="mt-0.5"
        checked={on}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>
        {label}
        {hint ? <span className="block text-xs text-muted">{hint}</span> : null}
      </span>
    </label>
  );
}
