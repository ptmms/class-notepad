// 백그라운드: 사이드 패널 열기 + 우클릭 메뉴로 웹 내용 담기
const MAX_CLIP = 20000;

async function setup() {
  try {
    await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
    await chrome.contextMenus.removeAll();
    const url = ['http://*/*', 'https://*/*'];
    chrome.contextMenus.create({ id: 'clip-text', title: '선택한 내용을 수업 메모장에 담기', contexts: ['selection'] });
    chrome.contextMenus.create({ id: 'clip-page', title: '이 페이지 주소를 수업 메모장에 담기', contexts: ['page'], documentUrlPatterns: url });
  } catch (err) {
    console.error('[수업 메모장] 초기 설정 실패', err);
  }
}
chrome.runtime.onInstalled.addListener(setup);

chrome.contextMenus.onClicked.addListener((info, tab) => {
  // 사용자 동작이 유효한 동안 바로 패널을 연다 (await 이후에는 열 수 없음)
  if (tab?.windowId >= 0) {
    chrome.sidePanel.open({ windowId: tab.windowId }).catch((err) => console.warn('[수업 메모장] 패널 열기 실패', err));
  }
  const raw = info.pageUrl || tab?.url || '';
  const clip = {
    text: info.menuItemId === 'clip-text' ? String(info.selectionText || '').slice(0, MAX_CLIP) : '',
    title: String(tab?.title || '').slice(0, 200),
    url: /^https?:\/\//i.test(raw) ? raw.slice(0, 2000) : '',
    at: Date.now()
  };
  // 담을 때마다 별도 키를 써서 동시에 여러 번 담아도 유실되지 않게 한다
  chrome.storage.local.set({ [`clip:${clip.at}-${crypto.randomUUID()}`]: clip })
    .catch((err) => console.error('[수업 메모장] 담기 실패', err));
});
