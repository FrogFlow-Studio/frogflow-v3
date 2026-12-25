import type { BotSpec } from "../spec";

/** Пример для модели и тестов: заявка в салон на ru и kk (услуга, имя, телефон, записка владельцу). */
export function salonSpec(): BotSpec {
  return {
    specVersion: 1,
    bot: { name: "Салон Айгерим", languages: ["ru", "kk"], defaultLanguage: "ru" },
    tables: {
      services: {
        label: { ru: "Услуги", kk: "Қызметтер" },
        fields: {
          name: { type: "text", label: { ru: "Название", kk: "Атауы" }, required: true },
          price: { type: "money", label: { ru: "Цена", kk: "Бағасы" } },
        },
        rows: [
          { name: "Стрижка", price: 5000 },
          { name: "Маникюр", price: 7000 },
        ],
      },
      requests: {
        label: { ru: "Заявки", kk: "Өтінімдер" },
        fields: {
          service: { type: "text", label: { ru: "Услуга", kk: "Қызмет" } },
          name: { type: "text", label: { ru: "Имя", kk: "Аты" } },
          phone: { type: "phone", label: { ru: "Телефон", kk: "Телефон" } },
        },
      },
    },
    start: "hello",
    commands: { start: "hello" },
    steps: {
      hello: {
        type: "message",
        text: { ru: "Здравствуйте! Записать вас?", kk: "Сәлеметсіз бе! Жазайын ба?" },
        buttons: [
          { text: { ru: "Записаться", kk: "Жазылу" }, go: "choose_service" },
          {
            text: { ru: "Связаться с администратором", kk: "Әкімшімен байланысу" },
            go: "operator",
          },
        ],
      },
      choose_service: {
        type: "pick",
        text: { ru: "Выберите услугу", kk: "Қызметті таңдаңыз" },
        from: "services",
        label: "name",
        saveAs: "service",
        next: "ask_name",
      },
      ask_name: {
        type: "ask",
        text: { ru: "Как вас зовут?", kk: "Атыңыз кім?" },
        input: "text",
        saveAs: "name",
        next: "ask_phone",
      },
      ask_phone: {
        type: "ask",
        text: { ru: "{name}, ваш телефон?", kk: "{name}, телефоныңыз?" },
        input: "phone",
        saveAs: "phone",
        next: "save_request",
      },
      save_request: {
        type: "save",
        table: "requests",
        values: { service: "{service.name}", name: "{name}", phone: "{phone}" },
        next: "notify",
      },
      notify: {
        type: "notify_owner",
        text: {
          ru: "Новая заявка: {service.name}, {name}, {phone}",
          kk: "Жаңа өтінім: {service.name}, {name}, {phone}",
        },
        next: "done",
      },
      done: { type: "end", text: { ru: "Спасибо! Мы перезвоним.", kk: "Рахмет! Хабарласамыз." } },
      operator: {
        type: "handoff",
        text: { ru: "Сейчас подключится администратор.", kk: "Қазір әкімші қосылады." },
      },
    },
  };
}
