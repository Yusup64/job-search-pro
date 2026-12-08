(() => {
  const onJobsPage = () => /^\/jobs(?:\/|$)/u.test(location.pathname)
  if (location.origin !== 'https://www.linkedin.com' || !onJobsPage() || globalThis.jobSearchProHighlightsInstalled) return false
  globalThis.jobSearchProHighlightsInstalled = true

  const newCard = '[role="button"][componentkey^="job-card-component-ref-"]'
  const oldCard = '.job-card-container, .jobs-search__results-list .job-search-card'
  // The current results put the status in the last metadata row below the title and company.
  const newStatus = ':scope > [componentkey^="job-card-component-ref-"] > div > div:nth-child(2) > div:nth-child(2) > div:last-child > p'
  const oldStatus = [
    '.job-card-container__footer-item:not(:has(.job-card-container__footer-job-state))',
    '.job-card-container__footer-job-state',
    '.base-search-card__metadata > [class*="status"]',
    '.base-search-card__metadata > [class*="promoted"]',
  ].join(', ')
  const cardMark = 'data-job-search-pro-highlight'
  const statusMark = 'data-job-search-pro-status'
  const promoted = /^(?:promoted(?: by (?:the )?hirer)?|promu(?:e)?(?: par (?:le recruteur|l[’']employeur))?|sponsorisé(?:e)?|推广(?:职位)?|推廣(?:職缺)?)$/iu
  const applied = /^(?:applied(?: on .+)?|candidature (?:envoyée|soumise)|postulé|已申请|已申請|已投递|已投遞)$/iu

  let enabled = false
  let frame = 0
  let markedCards = new Map()
  let markedStatuses = new Map()

  function readStatus(element) {
    for (const value of [element.getAttribute('aria-label'), element.textContent]) {
      const label = value?.trim().replace(/\s+/gu, ' ')
      if (!label) continue
      if (applied.test(label)) return 'applied'
      if (promoted.test(label)) return 'promoted'
    }
  }

  function updateMarks(attribute, previous, next) {
    for (const [element, status] of next) {
      if (element.getAttribute(attribute) !== status) element.setAttribute(attribute, status)
    }
    for (const element of previous.keys()) {
      if (!next.has(element)) element.removeAttribute(attribute)
    }
    return next
  }

  function paint() {
    frame = 0
    const cards = new Map()
    const statuses = new Map()
    if (enabled && onJobsPage()) {
      for (const card of document.querySelectorAll(`${newCard}, ${oldCard}`)) {
        for (const label of card.querySelectorAll(card.matches(newCard) ? newStatus : oldStatus)) {
          const status = readStatus(label)
          if (!status) continue
          statuses.set(label, status)
          if (status === 'applied' || !cards.has(card)) cards.set(card, status)
        }
      }
    }
    markedCards = updateMarks(cardMark, markedCards, cards)
    markedStatuses = updateMarks(statusMark, markedStatuses, statuses)
  }

  const observer = new MutationObserver(() => {
    if (!frame) frame = requestAnimationFrame(paint)
  })

  function refresh() {
    observer.disconnect()
    cancelAnimationFrame(frame)
    paint()
    if (enabled && onJobsPage()) {
      observer.observe(document.documentElement, {
        childList: true, subtree: true, characterData: true, attributes: true,
        attributeFilter: ['aria-label', 'componentkey'],
      })
    }
  }

  function loadSetting() {
    void chrome.storage.local.get('settings').then(({ settings }) => {
      enabled = settings?.highlightLinkedInJobs === true
      refresh()
    }).catch(() => {
      enabled = false
      refresh()
    })
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes.settings) return
    const next = changes.settings.newValue?.highlightLinkedInJobs === true
    if (enabled === next) return
    enabled = next
    refresh()
  })
  window.navigation.addEventListener('navigatesuccess', refresh)
  window.addEventListener('pageshow', loadSetting)
  loadSetting()
  return true
})()
