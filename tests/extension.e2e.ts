import { cp, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium, expect, test as base, type BrowserContext, type Page } from '@playwright/test'

const extensionPath = resolve('dist')
const linkedinJobs = /^https:\/\/www\.linkedin\.com\/jobs\/search(?:-results)?\//u

async function loadExtension(profile: string, path = extensionPath) {
  const context = await chromium.launchPersistentContext(profile, {
    channel: 'chromium',
    headless: true,
    args: [
      `--disable-extensions-except=${path}`, `--load-extension=${path}`, '--enable-unsafe-extension-debugging',
      '--host-resolver-rules=MAP www.linkedin.com ~NOTFOUND', '--no-proxy-server',
    ],
    viewport: { width: 420, height: 600 },
    acceptDownloads: true,
  })
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker')
  const url = new URL(worker.url())
  return { context, popup: `${url.protocol}//${url.host}/popup.html` }
}

const test = base.extend<{ extension: {
  context: BrowserContext; page: Page; popup: string; links: () => Promise<URL[]>; errors: string[];
} }>({
  extension: async ({}, use, info) => {
    const { context, popup } = await loadExtension(info.outputPath('profile'))
    const inspector = await context.newCDPSession(context.pages()[0])
    const links = async () => {
      const { targetInfos } = await inspector.send('Target.getTargets')
      return targetInfos.filter((target) => target.type === 'page' && linkedinJobs.test(target.url))
        .map((target) => new URL(target.url))
    }
    const errors: string[] = []
    const page = await context.newPage()
    page.on('pageerror', (error) => errors.push(error.message))
    await page.goto(popup)
    await use({ context, page, popup, links, errors })
    await context.close()
    expect(errors).toEqual([])
  },
})

test('loads the built manifest and keeps the primary action visible while filters scroll', async ({ extension }) => {
  const { page } = extension
  await expect(page.getByRole('heading', { name: 'Job Search Pro' })).toBeVisible()
  const repository = page.getByRole('link', { name: 'View source on GitHub' })
  await expect(repository).toBeInViewport()
  await expect(repository).toHaveAttribute('href', 'https://github.com/Yusup64/job-search-pro')
  await expect(page.getByRole('button', { name: 'Search LinkedIn · 3 tabs' })).toBeInViewport()
  await expect(page.getByRole('button', { name: '24h', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('checkbox', { name: 'Hybrid' })).not.toBeChecked()
  await expect(page.getByRole('checkbox', { name: 'Hybrid' })).toBeInViewport()
  const manifest = await page.evaluate(() => chrome.runtime.getManifest())
  expect(manifest.manifest_version).toBe(3)
  expect(manifest.permissions).toEqual(['storage', 'scripting', 'activeTab'])
  expect(manifest.host_permissions).toBeUndefined()
  expect(manifest.optional_host_permissions).toEqual(['https://www.linkedin.com/*'])
  expect(await page.evaluate(() => chrome.permissions.contains({ origins: ['https://www.linkedin.com/*'] }))).toBe(false)
  expect(await page.evaluate(() => chrome.management.getPermissionWarningsByManifest(JSON.stringify(chrome.runtime.getManifest()))))
    .toEqual([])
  const bounds = await page.locator('.view').evaluate((view) => ({
    outerHeight: document.body.offsetHeight,
    filtersHeight: view.clientHeight,
    scrollHeight: view.scrollHeight,
  }))
  expect(bounds.outerHeight).toBe(600)
  expect(bounds.scrollHeight).toBeGreaterThan(bounds.filtersHeight)
})

test('floats multi-select filters above the form without shifting it', async ({ extension }) => {
  const { page } = extension
  const jobs = page.getByRole('button', { name: /^Job type —/u })
  await jobs.scrollIntoViewIfNeeded()
  const layout = () => page.getByRole('main', { name: 'Search', exact: true }).evaluate((view) => ({
    scrollTop: view.scrollTop,
    scrollHeight: view.scrollHeight,
    dateTop: view.querySelector('#date-heading')?.getBoundingClientRect().top,
    searchTop: document.querySelector('.launch-button')?.getBoundingClientRect().top,
  }))
  const initial = await layout()

  await jobs.click()
  const jobOptions = page.getByRole('group', { name: 'Job type', exact: true })
  await expect(jobOptions).toBeVisible()
  expect(await layout()).toEqual(initial)
  const box = await jobOptions.boundingBox()
  expect(box?.y).toBeGreaterThanOrEqual(0)
  expect(box!.y + box!.height).toBeLessThanOrEqual(600)
  await jobOptions.getByRole('checkbox', { name: 'Full-time' }).check()
  await jobOptions.getByRole('checkbox', { name: 'Contract', exact: true }).check()
  await expect(jobs).toHaveAccessibleName('Job type — Full-time, Contract')
  expect(await layout()).toEqual(initial)

  await page.keyboard.press('Escape')
  await expect(jobOptions).toBeHidden()
  await expect(jobs).toBeFocused()

  await jobs.click()
  const experience = page.getByRole('button', { name: /^Experience level —/u })
  await experience.click()
  const experienceOptions = page.getByRole('group', { name: 'Experience level', exact: true })
  await expect(experienceOptions).toBeVisible()
  await expect(jobOptions).toBeHidden()
  expect(await layout()).toEqual(initial)
  await page.getByRole('heading', { name: 'Job Search Pro' }).click()
  await expect(experienceOptions).toBeHidden()
})

test('opens three real tabs through the worker, merges history, and restores filters', async ({ extension }) => {
  const { page, context, popup, links } = extension
  await page.getByRole('checkbox', { name: 'Hybrid' }).check()
  await page.getByRole('checkbox', { name: 'Remote' }).check()
  await page.getByLabel('Job type — Any type').click()
  await page.getByRole('checkbox', { name: 'Full-time' }).check()
  await page.getByRole('checkbox', { name: 'Contract', exact: true }).check()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: '1h', exact: true }).click()
  await page.getByText('Advanced filters', { exact: true }).click()
  const include = page.getByRole('textbox', { name: 'Add keyword' }).nth(0)
  await include.fill('TypeScript')
  await include.press('Enter')
  const exclude = page.getByRole('textbox', { name: 'Add keyword' }).nth(1)
  await exclude.fill('Senior')
  await exclude.press('Enter')

  await page.getByRole('button', { name: 'Search LinkedIn · 3 tabs' }).click()
  await expect.poll(async () => (await links()).length).toBe(3)
  expect((await links()).map((url) => url.searchParams.get('geoId')).sort())
    .toEqual(['101240143', '103815258', '104246759'])
  for (const url of await links()) {
    expect(url.searchParams.has('location')).toBe(false)
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      f_WT: '2,3', f_JT: 'C,F', f_TPR: 'r3600', sortBy: 'DD',
      keywords: '("Full Stack Engineer" OR "Frontend Engineer" OR "Software Engineer") AND "TypeScript" NOT ("Senior")',
    })
  }
  await expect(page.getByText('Opened 3 LinkedIn search tabs.')).toBeVisible()
  await page.getByRole('button', { name: 'History', exact: true }).click()
  await page.getByRole('button', { name: 'Run again' }).click()
  await expect.poll(async () => (await links()).length).toBe(6)
  await expect(page.getByText('2 runs', { exact: false })).toBeVisible()
  await expect(page.locator('.history-card')).toHaveCount(1)
  await page.getByRole('button', { name: 'Reuse' }).click()
  await expect(page.getByRole('checkbox', { name: 'Remote' })).toBeChecked()

  await page.close()
  const reopened = await context.newPage()
  await reopened.goto(popup)
  await expect(reopened.getByRole('button', { name: '1h', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await reopened.getByRole('button', { name: 'History', exact: true }).click()
  await expect(reopened.locator('.history-card')).toHaveCount(1)
  await reopened.getByRole('button', { name: 'Clear search history' }).click()
  await reopened.getByRole('dialog').getByRole('button', { name: 'Clear', exact: true }).click()
  await expect(reopened.getByText('No search history yet')).toBeVisible()
})

test('imports the current LinkedIn location and a pasted link, then reruns the saved IDs', async ({ extension }) => {
  const { page, context, links, popup } = extension
  const linkedIn = await context.newPage()
  const currentUrl = 'https://www.linkedin.com/jobs/search-results/?keywords=test&geoId=102772228'
  await linkedIn.route(currentUrl, (route) => route.fulfill({ contentType: 'text/html', body: '<title>LinkedIn Jobs fixture</title>' }))
  await linkedIn.goto(currentUrl)
  await linkedIn.bringToFront()

  const debuggerSession = await context.browser()!.newBrowserCDPSession()
  const { targetInfos } = await debuggerSession.send('Target.getTargets', { filter: [{ type: 'tab', exclude: false }] })
  const target = targetInfos.find(({ url }) => url === currentUrl)
  expect(target).toBeDefined()
  await debuggerSession.send('Extensions.triggerAction', { id: new URL(popup).hostname, targetId: target!.targetId })
  await debuggerSession.detach()
  expect(await page.evaluate(() => chrome.permissions.contains({ origins: ['https://www.linkedin.com/*'] }))).toBe(false)

  const importButton = page.getByRole('button', { name: 'Import current location' })
  // Keep the LinkedIn tab active, as it would be under a toolbar popup.
  await importButton.evaluate((button) => (button as HTMLButtonElement).click())
  const dialog = page.getByRole('dialog', { name: 'Import a LinkedIn location' })
  const linkField = dialog.getByRole('textbox', { name: 'LinkedIn Jobs search link' })
  await expect(linkField).toHaveValue(currentUrl)
  await expect(dialog.getByRole('status')).toContainText('102772228')
  await dialog.getByRole('textbox', { name: 'Location name' }).fill('Shanghai, China')
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Remove Shanghai, China from selection' })).toBeVisible()

  await page.bringToFront()
  await importButton.click()
  await linkField.fill('https://www.linkedin.com.example.org/jobs/search/?geoId=103644278')
  await expect(dialog.getByRole('alert')).toContainText('selected location')
  await expect(dialog.getByRole('button', { name: 'Save', exact: true })).toBeDisabled()
  await linkField.fill('https://www.linkedin.com/jobs/search/?geoId=103644278&location=United+States&trackingId=ignore')
  await expect(dialog.getByRole('textbox', { name: 'Location name' })).toHaveValue('United States')
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Remove United States from selection' })).toBeVisible()

  await page.getByRole('button', { name: 'Save search', exact: true }).click()
  const save = page.getByRole('dialog', { name: 'Save search' })
  await save.getByRole('textbox', { name: 'Search name' }).fill('International search')
  await save.getByRole('button', { name: 'Save search' }).click()
  await expect(page.getByRole('heading', { name: 'International search' })).toBeVisible()

  await linkedIn.close()
  await page.reload()
  await page.getByRole('button', { name: 'Saved', exact: true }).click()
  await page.getByRole('button', { name: 'Run search' }).click()
  await expect.poll(async () => (await links()).map((url) => url.searchParams.get('geoId')).sort())
    .toEqual(['101240143', '102772228', '103644278', '103815258', '104246759'])
  for (const url of await links()) {
    expect(url.pathname).toBe('/jobs/search-results/')
    expect(url.searchParams.has('location')).toBe(false)
    expect(url.searchParams.has('trackingId')).toBe(false)
  }
})

test('reuses custom contract keywords across sessions and includes only selected terms in searches', async ({ extension }) => {
  const { page, links } = extension
  await page.getByText('Advanced filters', { exact: true }).click()
  const input = page.getByRole('textbox', { name: 'Add a contract keyword', exact: true })
  await expect(page.getByRole('checkbox', { name: 'CDI', exact: true })).toHaveCount(0)
  for (const keyword of ['Fixed-term', 'Werkstudent', '正社員']) {
    await input.fill(keyword)
    await input.press('Enter')
    await expect(page.getByRole('checkbox', { name: keyword, exact: true })).toBeChecked()
  }

  await page.getByRole('checkbox', { name: 'Werkstudent', exact: true }).uncheck()
  const query = page.locator('.boolean-preview')
  await expect(query).toContainText('AND ("Fixed-term" OR "正社員")')
  await expect(query).not.toContainText('Werkstudent')

  await page.reload()
  await page.getByText('Advanced filters', { exact: true }).click()
  const student = page.getByRole('checkbox', { name: 'Werkstudent', exact: true })
  await expect(student).toBeVisible()
  await expect(student).not.toBeChecked()
  await expect(page.getByRole('checkbox', { name: '正社員', exact: true })).toBeChecked()
  await page.getByRole('button', { name: 'Remove Werkstudent from the list' }).click()
  await expect(student).toHaveCount(0)

  await page.getByRole('button', { name: 'Search LinkedIn · 3 tabs' }).click()
  await expect.poll(async () => (await links()).length).toBe(3)
  for (const url of await links()) {
    const keywords = url.searchParams.get('keywords')
    expect(keywords).toContain('AND ("Fixed-term" OR "正社員")')
    expect(keywords).not.toContain('Werkstudent')
  }
})

test('confirms large batches and continues after the popup document closes', async ({ extension }) => {
  const { page, context, popup, links } = extension
  await page.getByRole('button', { name: 'Location library' }).click()
  const library = page.getByRole('dialog')
  await library.getByRole('button', { name: 'Deselect all' }).click()
  for (const name of ['Paris', 'Lyon', 'Bordeaux', 'Toulouse', 'Nantes', 'Lille']) {
    await library.getByRole('checkbox', { name: new RegExp(`^${name} City`, 'u') }).check()
  }
  await library.getByRole('button', { name: 'Done' }).click()
  await page.getByRole('button', { name: 'Search LinkedIn · 6 tabs' }).click()
  await expect(page.getByRole('dialog', { name: 'Open 6 search tabs?' })).toBeVisible()
  await page.keyboard.press('Escape')
  expect(await links()).toHaveLength(0)
  await page.getByRole('button', { name: 'Search LinkedIn · 6 tabs' }).click()
  const worker = context.serviceWorkers()[0]
  await worker.evaluate(() => {
    const createTab = chrome.tabs.create.bind(chrome.tabs)
    let opened = 0
    chrome.tabs.create = (async (properties: chrome.tabs.CreateProperties) => {
      if (++opened === 2) await new Promise<void>((resume) => {
        Object.assign(globalThis, { resumeTabCreation: resume })
      })
      return createTab(properties)
    }) as typeof chrome.tabs.create
  })
  await page.getByRole('button', { name: 'Open 6 tabs' }).click()
  await expect.poll(async () => (await links()).length).toBe(1)
  await expect.poll(() => worker.evaluate(() => 'resumeTabCreation' in globalThis)).toBe(true)
  await page.close()
  await worker.evaluate(() => {
    const testWorker = globalThis as typeof globalThis & { resumeTabCreation: () => void }
    testWorker.resumeTabCreation()
  })
  await expect.poll(async () => (await links()).length).toBe(6)
  const reopened = await context.newPage()
  await reopened.goto(popup)
  await reopened.getByRole('button', { name: 'History', exact: true }).click()
  await expect(reopened.locator('.history-card')).toContainText('6 tabs')
})

test('preserves saved snapshots when library entries change and across a browser restart', async ({}, info) => {
  const profile = info.outputPath('restart-profile')
  const first = await loadExtension(profile)
  try {
    const page = await first.context.newPage()
    await page.goto(first.popup)
    await page.getByRole('button', { name: 'Remove Paris from selection', exact: true }).click()
    const knownPlace = page.getByRole('textbox', { name: 'Add city or region' })
    await knownPlace.fill('Paris')
    await knownPlace.press('Enter')
    await expect(page.getByRole('button', { name: 'Remove Paris from selection', exact: true })).toBeVisible()
    await expect.poll(async () => (await page.evaluate(() => chrome.storage.local.get('locations'))).locations.length).toBe(12)
    const input = page.getByRole('textbox', { name: 'Add a job title' })
    await input.fill('Développeur C++')
    await input.press('Enter')
    await expect(page.getByRole('button', { name: 'Remove Développeur C++ from selection' })).toBeVisible()
    await page.getByRole('button', { name: 'Save search', exact: true }).click()
    const save = page.getByRole('dialog', { name: 'Save search' })
    await save.getByRole('textbox', { name: 'Search name' }).fill('Paris Full Stack CDI')
    await save.getByRole('checkbox', { name: 'Pin to top' }).check()
    await save.getByRole('button', { name: 'Save search' }).click()
    await expect(page.getByRole('heading', { name: 'Paris Full Stack CDI' })).toBeVisible()

    await page.getByRole('button', { name: 'Search', exact: true }).click()
    await page.getByRole('button', { name: 'Job title library' }).click()
    const library = page.getByRole('dialog')
    await library.getByRole('button', { name: 'Delete Développeur C++' }).click()
    await library.getByRole('button', { name: 'Delete', exact: true }).click()
    await library.getByRole('button', { name: 'Done' }).click()
    await expect(page.getByRole('button', { name: 'Remove Développeur C++ from selection' })).toHaveCount(0)

    const location = page.getByRole('textbox', { name: 'Add city or region' })
    await location.fill('Paris, Texas, United States')
    await location.press('Enter')
    await expect(page.getByRole('button', { name: 'Remove Paris, Texas, United States from selection' })).toBeVisible()
  } finally {
    await first.context.close()
  }

  const second = await loadExtension(profile)
  try {
    const page = await second.context.newPage()
    await page.goto(second.popup)
    await expect(page.getByRole('button', { name: 'Remove Paris, Texas, United States from selection' })).toBeVisible()
    await page.getByRole('button', { name: 'Saved', exact: true }).click()
    const preset = page.locator('.search-card').filter({ hasText: 'Paris Full Stack CDI' })
    await expect(preset).toContainText('Développeur C++')
    await preset.getByRole('button', { name: 'Edit', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Remove Développeur C++ from selection' })).toBeVisible()
    await page.getByRole('button', { name: 'Remove Frontend Engineer from selection' }).click()
    await page.getByRole('button', { name: 'Save changes', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Save changes' })
    await dialog.getByRole('button', { name: 'Save changes' }).click()
    await expect(preset).not.toContainText('Frontend Engineer')
    await expect(preset).toContainText('Développeur C++')
  } finally {
    await second.context.close()
  }
})

test('exports and validates backups, confirms replacement, and switches language', async ({ extension }) => {
  const { page } = extension
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const downloadEvent = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export configuration' }).click()
  const download = await downloadEvent
  expect(download.suggestedFilename()).toMatch(/^job-search-pro-backup-\d{4}-\d{2}-\d{2}\.json$/u)
  const input = page.locator('input[type="file"]')
  await input.setInputFiles({ name: 'invalid.json', mimeType: 'application/json', buffer: Buffer.from('{}') })
  await expect(page.getByRole('alert')).toContainText('Choose a valid Job Search Pro JSON backup')
  const output = await download.path()
  await input.setInputFiles(output)
  await page.getByRole('button', { name: 'Replace', exact: true }).click()
  const confirm = page.getByRole('dialog', { name: 'Replace all local data?' })
  await confirm.getByRole('button', { name: 'Replace', exact: true }).click()
  await expect(page.getByText('Configuration imported.')).toBeVisible()

  await page.getByRole('combobox', { name: 'Language' }).selectOption('zh-CN')
  await expect(page.getByRole('heading', { name: '设置' })).toBeVisible()
  await page.getByRole('combobox', { name: '界面语言' }).selectOption('fr')
  await expect(page.getByRole('heading', { name: 'Paramètres' })).toBeVisible()
})

test('only requests LinkedIn site access when the highlight switch is enabled', async ({ extension }) => {
  const { context, page } = extension
  const worker = context.serviceWorkers()[0]
  await worker.evaluate(() => {
    const calls: chrome.permissions.Permissions[] = []
    Object.assign(globalThis, { highlightPermissionRequests: calls })
    chrome.permissions.request = (async (request: chrome.permissions.Permissions) => {
      calls.push(request)
      return false
    }) as typeof chrome.permissions.request
  })
  const requests = () => worker.evaluate(() => (globalThis as typeof globalThis & {
    highlightPermissionRequests: chrome.permissions.Permissions[];
  }).highlightPermissionRequests)

  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const toggle = page.getByRole('switch', { name: 'Highlight promoted and applied jobs' })
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  expect(await requests()).toEqual([])
  await toggle.click()
  await expect(page.getByRole('alert')).toContainText('Allow LinkedIn site access')
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  expect(await requests()).toEqual([{ origins: ['https://www.linkedin.com/*'] }])

  // An enabled preference from an older build needs fresh permission if Chrome withdrew access.
  await page.evaluate(async () => {
    const { settings } = await chrome.storage.local.get('settings') as { settings: Record<string, unknown> }
    await chrome.storage.local.set({ settings: { ...settings, highlightLinkedInJobs: true } })
  })
  await page.reload()
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  expect(await requests()).toHaveLength(1)
})

test('highlights jobs after opt-in and remembers the settings switch across pages', async ({}, info) => {
  // Grant site access in a disposable build because headless Chrome cannot accept its toolbar prompt.
  const path = info.outputPath('extension-with-site-access')
  await cp(extensionPath, path, { recursive: true })
  const manifestPath = resolve(path, 'manifest.json')
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
  await writeFile(manifestPath, JSON.stringify({ ...manifest, host_permissions: manifest.optional_host_permissions }))

  const card = (id: string, title: string, ...statuses: string[]) => `
    <div id="${id}" role="button" tabindex="0" componentkey="job-card-component-ref-${id}">
      <div componentkey="job-card-component-ref-${id}"><div>
        <figure></figure>
        <div>
          <div><p>${title}</p></div>
          <div><div class="fixture-status-row">${statuses.map((status) => `<p>${status}</p>`).join('')}</div></div>
        </div>
      </div></div>
    </div>`
  const results = `<!doctype html><style>
    .fixture-status-row { display: flex; align-items: center; flex-wrap: wrap; gap: 4px; }
    .fixture-status-row p { font: 12px/18px sans-serif; margin: 0; }
  </style><main>
    ${card('promoted', 'Backend Engineer', 'Viewed', 'Promoted by hirer')}
    ${card('applied', 'Full Stack Engineer', 'Applied')}
    ${card('both', 'Software Engineer', 'Applied', 'Promoted')}
    ${card('regular', 'Applied', 'Easy Apply')}
    <div id="older" class="job-card-container"><p class="job-card-container__footer-item">
      <span class="job-card-container__footer-job-state">Candidature envoyée</span>
    </p></div>
  </main>`

  const { context, popup } = await loadExtension(info.outputPath('profile'), path)
  try {
    const jobs = await context.newPage()
    await jobs.route('https://www.linkedin.com/**', (route) => route.fulfill({ contentType: 'text/html; charset=utf-8', body: results }))
    await jobs.goto('https://www.linkedin.com/jobs/search-results/')
    const mark = 'data-job-search-pro-highlight'
    const status = 'data-job-search-pro-status'
    const highlighted = jobs.locator(`[${mark}]`)
    await expect(highlighted).toHaveCount(0)
    const originalBounds = await jobs.locator('#promoted').boundingBox()

    const page = await context.newPage()
    await page.goto(popup)
    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    const toggle = page.getByRole('switch', { name: 'Highlight promoted and applied jobs' })
    await expect(toggle).toHaveAttribute('aria-checked', 'false')
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-checked', 'true')
    await jobs.bringToFront()
    await expect(jobs.locator('#promoted')).toHaveAttribute(mark, 'promoted')
    await expect(jobs.locator('#applied')).toHaveAttribute(mark, 'applied')
    await expect(jobs.locator('#both')).toHaveAttribute(mark, 'applied')
    const both = jobs.locator('#both')
    await expect(both.getByText('Promoted', { exact: true })).toHaveAttribute(status, 'promoted')
    await expect(both.getByText('Applied', { exact: true })).toHaveAttribute(status, 'applied')
    await expect(both.getByText('Promoted', { exact: true })).toHaveCSS('background-color', 'rgb(250, 241, 225)')
    await expect(both.getByText('Applied', { exact: true })).toHaveCSS('background-color', 'rgb(201, 239, 218)')
    const icons = await both.locator(`[${status}]`).evaluateAll((labels) => labels.map((label) => getComputedStyle(label, '::before').maskImage))
    expect(icons).toHaveLength(2)
    expect(icons.every((icon) => icon.startsWith('url("data:image/svg+xml,'))).toBe(true)
    expect(new Set(icons).size).toBe(2)
    await expect(jobs.locator('#older')).toHaveAttribute(mark, 'applied')
    await expect(jobs.locator(`#older [${status}]`)).toHaveCount(1)
    await expect(jobs.locator('#regular')).not.toHaveAttribute(mark, /.+/u)
    await expect(jobs.locator('#promoted')).toHaveCSS('background-image', /linear-gradient/u)
    expect(await jobs.locator('#promoted').boundingBox()).toEqual(originalBounds)

    await jobs.getByText('Promoted by hirer', { exact: true }).evaluate((label) => { label.textContent = 'Viewed' })
    await expect(jobs.locator('#promoted')).not.toHaveAttribute(mark, /.+/u)
    await jobs.locator('main').evaluate((list, html) => list.insertAdjacentHTML('beforeend', html), card('new', 'New job', '已申请'))
    await expect(jobs.locator('#new')).toHaveAttribute(mark, 'applied')

    await jobs.goto('https://www.linkedin.com/feed/')
    await expect(highlighted).toHaveCount(0)
    await jobs.evaluate(() => history.pushState({}, '', '/jobs/search-results/'))
    await expect(highlighted).toHaveCount(4)
    await jobs.reload()
    await expect(highlighted).toHaveCount(4)

    await page.bringToFront()
    await toggle.press('Space')
    await expect(toggle).toHaveAttribute('aria-checked', 'false')
    await jobs.bringToFront()
    await expect(jobs.locator(`[${mark}], [${status}]`)).toHaveCount(0)
    await expect(jobs.locator('#promoted')).toHaveCSS('background-image', 'none')
    expect(await jobs.locator('#promoted').boundingBox()).toEqual(originalBounds)

    await jobs.reload()
    await page.reload()
    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    await expect(toggle).toHaveAttribute('aria-checked', 'false')
    await expect(highlighted).toHaveCount(0)
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-checked', 'true')
    await jobs.bringToFront()
    await expect(highlighted).toHaveCount(4)
  } finally {
    await context.close()
  }
})
