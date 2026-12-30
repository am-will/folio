// The launcher never reads page contents or touches the vault.
async function launch() {
  const url = chrome.runtime.getURL('index.html')
  const [tab] = await chrome.runtime.getContexts({ contextTypes: ['TAB'], documentUrls: [url] })
  if (tab) {
    try {
      await chrome.tabs.update(tab.tabId, { active: true })
      await chrome.windows.update(tab.windowId, { focused: true })
      return
    } catch {
      /* The tab may have closed in the meantime. */
    }
  }
  await chrome.tabs.create({ url })
}
chrome.action.onClicked.addListener(launch)
chrome.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === 'install') launch()
})
