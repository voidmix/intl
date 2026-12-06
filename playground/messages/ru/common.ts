import type { LocaleMessages } from "../../../src/core";
import type { common as enCommon } from "../en/common";

export const common = {
  brand: "Kipivo",
  hero: {
    title: "Запускайте быстрее на {count} языках без компиляции",
    subtitle: "На базе ICU MessageFormat, ленивых чанков и полной типизации TypeScript.",
  },
  greeting: "С возвращением, {name}!",
  files:
    "{count, plural, =0 {Нет изменённых файлов в {repo}} one {Изменён # файл в {repo}} few {Изменено # файла в {repo}} many {Изменено # файлов в {repo}} other {Изменено # файла в {repo}}}",
  roleBadge: "{role, select, admin {Администратор} member {Участник} other {Гость}}",
  rank: "Место в рейтинге: {place, number}",
  tos: "Продолжая, вы принимаете <terms>Условия использования</terms> и <privacy>Политику конфиденциальности</privacy>.",
  literalBraces: "Используйте синтаксис '{variable}' в шаблонах для {env}.",
  switchLanguage: "Язык",
  openSettings: "Открыть настройки (ленивое пространство имён)",
  closeSettings: "Скрыть настройки",
} as const satisfies LocaleMessages<typeof enCommon>;
