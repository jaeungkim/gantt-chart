import { defineI18n } from 'fumadocs-core/i18n';
import { defineI18nUI } from 'fumadocs-ui/i18n';

export const i18n = defineI18n({
  defaultLanguage: 'en',
  languages: ['en', 'ko'],
  hideLocale: 'default-locale',
});

export const { provider } = defineI18nUI(i18n, {
  en: { displayName: 'English' },
  ko: {
    displayName: '한국어',
    'Choose a language(language switcher)': '언어 선택',
    'Close Search(search dialog)(aria-label)': '검색 닫기',
    'Close Sidebar(sidebar)(aria-label)': '사이드바 닫기',
    'Copied Anchor Link(heading anchor)(aria-label)': '제목 링크 복사됨',
    'Copied Text(code block)(aria-label)': '코드 복사됨',
    'Copy Anchor Link(heading anchor)(aria-label)': '제목 링크 복사',
    'Copy Text(code block)(aria-label)': '코드 복사',
    'Next Page(pagination)': '다음 페이지',
    'No results found(search dialog)': '검색 결과가 없어요',
    'On this page(table of contents)': '이 페이지에서',
    'Open Search(search trigger)(aria-label)': '검색 열기',
    'Open Sidebar(sidebar)(aria-label)': '사이드바 열기',
    'Previous Page(pagination)': '이전 페이지',
    'Search failed(search dialog)': '검색하지 못했어요',
    'Search failed, showing results for {query}(search dialog)':
      '검색하지 못해서 {query}의 결과를 보여주고 있어요',
    'Search(search dialog)': '검색',
    'Search(search trigger)': '검색',
    'Toggle Menu(home layout header)(aria-label)': '메뉴 열고 닫기',
    'Toggle Theme(theme switcher)(aria-label)': '테마 바꾸기',
  },
});
