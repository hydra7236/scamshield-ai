const MENU_ID = 'scamshield-check-link';

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: MENU_ID,
    title: 'Check link with ScamShield',
    contexts: ['link'],
  });
});

chrome.contextMenus.onClicked.addListener(async (info) => {
  if (info.menuItemId !== MENU_ID || !info.linkUrl) return;

  const popup = `popup.html?url=${encodeURIComponent(info.linkUrl)}`;
  try {
    await chrome.action.setPopup({ popup });
    await chrome.action.openPopup();
  } catch {
    const resultPage = chrome.runtime.getURL(popup);
    await chrome.tabs.create({ url: resultPage });
  }
});

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === 'RESET_ACTION_POPUP') {
    chrome.action.setPopup({ popup: 'popup.html' });
  }
});
