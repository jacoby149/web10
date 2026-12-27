import { initAccountButton } from './account'
import {
  createDemoSocialContextSource,
  loadSelectedSocialContext,
  type SocialContextSelection,
} from './social-context'

type ThemeChoice = 'system' | 'dark' | 'light'

const root = document.documentElement
const themeControl = document.querySelector<HTMLSelectElement>('#theme-select')
const media = window.matchMedia('(prefers-color-scheme: dark)')
const themeKey = 'appathon:theme'

function asThemeChoice(value: string | null): ThemeChoice {
  return value === 'dark' || value === 'light' ? value : 'system'
}

function applyTheme(choice: ThemeChoice): void {
  root.dataset.theme = choice === 'system' ? (media.matches ? 'dark' : 'light') : choice
}

if (themeControl) {
  let savedTheme: ThemeChoice = 'system'
  try {
    savedTheme = asThemeChoice(localStorage.getItem(themeKey))
  } catch {
    // Storage is optional in a static demo.
  }
  themeControl.value = savedTheme
  applyTheme(savedTheme)
  themeControl.addEventListener('change', () => {
    const choice = asThemeChoice(themeControl.value)
    applyTheme(choice)
    try {
      localStorage.setItem(themeKey, choice)
    } catch {
      // Keep the current tab usable when browser storage is denied.
    }
  })
  media.addEventListener('change', () => {
    if (themeControl.value === 'system') applyTheme('system')
  })
}

const panels = [...document.querySelectorAll<HTMLElement>('[data-view-panel]')]
if (panels.length) {
  const requested = new URLSearchParams(location.search).get('view')
  const fallback = panels.some((panel) => panel.dataset.viewPanel === 'overview')
    ? 'overview'
    : panels[0]?.dataset.viewPanel ?? ''
  const current = panels.some((panel) => panel.dataset.viewPanel === requested) ? requested : fallback
  panels.forEach((panel) => { panel.hidden = panel.dataset.viewPanel !== current })
  document.querySelectorAll<HTMLAnchorElement>('[data-view-link]').forEach((link) => {
    const target = new URL(link.href).searchParams.get('view') ?? 'overview'
    if (target === current) link.setAttribute('aria-current', 'page')
    else link.removeAttribute('aria-current')
  })
}

const toast = document.querySelector<HTMLElement>('.toast')
let toastTimer = 0
function announce(message: string): void {
  if (!toast) return
  toast.textContent = message
  toast.hidden = false
  window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => { toast.hidden = true }, 5200)
}

document.querySelectorAll<HTMLButtonElement>('[data-demo-message]').forEach((button) => {
  button.addEventListener('click', () => announce(button.dataset.demoMessage ?? 'Static demo only.'))
})

const audienceLabels: Record<string, string> = {
  private: 'Only me',
  group: 'A group I choose',
  public: 'Public on web10 Social',
}

const audienceBindings: Array<[HTMLSelectElement | null, string]> = [
  [document.querySelector<HTMLSelectElement>('#chess-audience'), '#chess-audience-summary'],
  [document.querySelector<HTMLSelectElement>('#music-audience'), '#music-audience-summary'],
  [document.querySelector<HTMLSelectElement>('#games-audience'), '#games-audience-summary'],
]

audienceBindings.forEach(([control, summarySelector]) => {
  if (!control) return
  const summary = document.querySelector<HTMLElement>(summarySelector)
  const update = () => {
    if (summary) summary.textContent = audienceLabels[control.value] ?? 'Only me'
  }
  control.addEventListener('change', update)
  update()
})

const streamAudience = document.querySelector<HTMLSelectElement>('#stream-audience')
const streamIncludeTitle = document.querySelector<HTMLInputElement>('#stream-include-title')
const streamIncludeProvider = document.querySelector<HTMLInputElement>('#stream-include-provider')
const streamSummary = document.querySelector<HTMLElement>('#stream-summary')
const streamGroupChooser = document.querySelector<HTMLElement>('#stream-group-chooser')
const streamGroup = document.querySelector<HTMLSelectElement>('#stream-group')

function updateStreamPreview(): void {
  if (!streamSummary) return
  const visible: string[] = []
  if (streamIncludeTitle?.checked) visible.push('sample title')
  if (streamIncludeProvider?.checked) visible.push('streaming provider')
  streamSummary.textContent = visible.length
    ? `Preview includes: ${visible.join(' and ')}.`
    : 'Preview shares only that you liked something—no title or provider.'
  if (streamGroupChooser) streamGroupChooser.hidden = streamAudience?.value !== 'group'
  const audienceSummary = document.querySelector<HTMLElement>('#stream-audience-summary')
  if (audienceSummary) {
    const value = streamAudience?.value ?? 'private'
    audienceSummary.textContent = value === 'group' && streamGroup
      ? streamGroup.value
      : (audienceLabels[value] ?? 'Only me')
  }
}

const streamControls: Array<HTMLInputElement | HTMLSelectElement | null> = [
  streamAudience, streamIncludeTitle, streamIncludeProvider, streamGroup,
]
streamControls.filter((control): control is HTMLInputElement | HTMLSelectElement => control !== null)
  .forEach((control) => control.addEventListener('change', updateStreamPreview))
updateStreamPreview()

document.querySelector<HTMLButtonElement>('#stream-preview-button')?.addEventListener('click', () => {
  const confirmButton = document.querySelector<HTMLButtonElement>('#stream-confirm-button')
  if (confirmButton) confirmButton.disabled = false
  updateStreamPreview()
  announce('Review the audience and details below. Nothing has been shared.')
})

document.querySelector<HTMLButtonElement>('#stream-confirm-button')?.addEventListener('click', () => {
  announce('Static prototype only. No viewing data was read and no Social post was sent.')
})

async function mountSocialContextPicker(): Promise<void> {
  const groupOptions = document.querySelector<HTMLElement>('#social-group-options')
  const personOptions = document.querySelector<HTMLElement>('#social-person-options')
  const loadButton = document.querySelector<HTMLButtonElement>('#load-social-context')
  const result = document.querySelector<HTMLElement>('#social-context-result')
  if (!groupOptions || !personOptions || !loadButton || !result) return

  const source = createDemoSocialContextSource()
  console.info('[appathon-social-context] loading fixture choices')
  const [groups, people] = await Promise.all([
    source.listSelectableGroups(),
    source.listSelectablePeople(),
  ])
  console.info('[appathon-social-context] fixture choices loaded', {
    groupCount: groups.length,
    personCount: people.length,
  })
  for (const group of groups) {
    const label = document.createElement('label')
    label.className = 'check-row'
    const input = document.createElement('input')
    input.type = 'checkbox'
    input.value = group.groupId
    input.dataset.socialGroup = ''
    const copy = document.createElement('span')
    copy.textContent = `${group.name} · ${group.membershipVisibility} membership fixture`
    label.append(input, copy)
    groupOptions.append(label)
  }
  for (const person of people) {
    const label = document.createElement('label')
    label.className = 'check-row'
    const input = document.createElement('input')
    input.type = 'checkbox'
    input.value = person.principalKey
    input.dataset.socialPerson = ''
    const copy = document.createElement('span')
    copy.textContent = `${person.displayName} · profile fixture`
    label.append(input, copy)
    personOptions.append(label)
  }

  loadButton.addEventListener('click', async () => {
    const selection: SocialContextSelection = {
      includeOwnProfile: document.querySelector<HTMLInputElement>('#social-include-profile')?.checked ?? false,
      personKeys: [...document.querySelectorAll<HTMLInputElement>('[data-social-person]:checked')].map((input) => input.value),
      groupIds: [...document.querySelectorAll<HTMLInputElement>('[data-social-group]:checked')].map((input) => input.value),
    }
    if (!selection.includeOwnProfile && selection.personKeys.length === 0 && selection.groupIds.length === 0) {
      result.textContent = 'Nothing selected; no Social context was read.'
      return
    }

    loadButton.disabled = true
    loadButton.textContent = 'Loading selected fixtures…'
    console.info('[appathon-social-context] preview requested', {
      includeOwnProfile: selection.includeOwnProfile,
      personKeys: selection.personKeys,
      groupIds: selection.groupIds,
    })
    try {
      const context = await loadSelectedSocialContext(source, selection)
      console.info('[appathon-social-context] selected fixture preview ready', {
        profileLoaded: context.profile !== null,
        peopleCount: context.people.length,
        groupsCount: context.groups.length,
      })
      result.replaceChildren()
      const heading = document.createElement('h3')
      heading.textContent = 'Selected fixture context'
      result.append(heading)
      const details = document.createElement('ul')
      const rows = [
        context.profile ? `Profile: ${context.profile.displayName}` : 'Profile: not selected',
        `People: ${context.people.map((person) => person.displayName).join(', ') || 'none selected'}`,
        `Groups: ${context.groups.map((group) => group.name).join(', ') || 'none selected'}`,
      ]
      for (const row of rows) {
        const item = document.createElement('li')
        item.textContent = row
        details.append(item)
      }
      result.append(details)
      announce('Only the selected fixture context was loaded. No web10 request occurred.')
    } catch (error) {
      console.error('[appathon-social-context] fixture preview failed', error)
      result.textContent = 'The fixture preview could not be loaded. Try again; no web10 request was made.'
    } finally {
      loadButton.disabled = false
      loadButton.textContent = 'Preview selected context'
    }
  })
}

void mountSocialContextPicker()
initAccountButton({ mount: '.header-tools' })
