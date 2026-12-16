export const bodies = {
  Earth: { name: '지구', radius: 6378.1366, file: '8k_earth_daymap.jpg' },
  Moon: { name: '달', radius: 1737.4, file: '8k_moon.jpg' },
  Sun: { name: '태양', radius: 695700, file: '2k_sun.jpg' },
}
export type Target = keyof typeof bodies
export const options = {
  names: '천체 이름', numbers: '관측 수치', orbit: '공전 궤도', axis: '자전축',
  equator: '적도', grid: '경위선', ecliptic: '황도면', stars: '별',
  galaxy: '은하수', figures: '별자리 선', air: '대기', clouds: '구름', shadow: '구름 그림자',
}
export type Option = keyof typeof options
export type Settings = Record<Option, boolean>
export const keys = Object.keys(options) as Option[]
export const storageKey = 'spacelecture.display.v1'

// Only restore known switches. Hiding the entire interface is session-only.
export function settings(): Settings {
  const defaults: Settings = {
    names: true, numbers: true, orbit: false, axis: false, equator: false,
    grid: false, ecliptic: false, stars: true, galaxy: false, figures: false,
    air: true, clouds: true, shadow: true,
  }
  try {
    const data = JSON.parse(localStorage.getItem(storageKey) ?? '{}')
    for (const k of keys) if (typeof data?.[k] === 'boolean') defaults[k] = data[k]
  } catch { /* Storage may be disabled or corrupt. */ }
  return defaults
}

export function persist(values: Settings) {
  try { localStorage.setItem(storageKey, JSON.stringify(values)) }
  catch { /* Keep in-memory controls available in private browsing. */ }
}
