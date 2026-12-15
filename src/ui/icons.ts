const shapes = {
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/><path stroke-width="3" d="M4 6h.1M4 12h.1M4 18h.1"/>',
  wheat: '<path d="M5 21 18 8M14 12Q8 12 10 5q5 2 4 7ZM10 16Q4 16 6 9q5 2 4 7Zm0 0q6-1 7 4-6 2-7-4Zm4-4q6-1 7 4-6 2-7-4Zm2-3q0-6 5-6 0 6-5 6Z"/>',
  crew: '<path d="M6 9q0-6 6-6t6 6M3 9h18M7 10c0 8 10 8 10 0M3 21q1-5 6-5l3 3 3-3q5 0 6 5Z"/>',
  pause: '<path stroke-width="4" d="M8 5v14M16 5v14"/>',
  route: '<circle cx="5" cy="18" r="2.5"/><circle cx="19" cy="6" r="2.5"/><path d="M7.5 18H16a3 3 0 0 0 0-6H8a3 3 0 1 1 0-6h8.5"/>',
  barrier: '<path d="M3 7h18v7H3zM6 14v6m12-6v6m-4-13-5 7m11-7-5 7M8 7l-5 7"/>',
  minus: '<path d="M5 12h14"/>',
  plus: '<path d="M5 12h14M12 5v14"/>',
  home: '<path d="M3 10L12 3l9 7v10H3zM10 20v-6h4v6M16 6V3h3v5"/>',
  focus: '<path d="M3 9V4h5m8 0h5v5m0 6v5h-5M8 20H3v-5M7 11l5-4 5 4v5H7zM12 16v-3"/>',
  hex: '<path d="m12 2 8.7 5v10L12 22l-8.7-5V7zM3.3 7l8.7 5 8.7-5M12 12v10"/>',
  flag: '<path d="M5 22V3m0 1c6-4 8 4 15 0v11c-7 4-9-4-15 0"/>',
  grid: '<path d="m12 7 4.5 2.5v5L12 17l-4.5-2.5v-5zM12 7V2M12 17v5M7.5 9.5 3 7m13.5 2.5L21 7M3 17l4.5-2.5m9 0L21 17M3 7l4.5-2.5M3 17v-5m18 5v-5M21 7l-4.5-2.5M7.5 19.5 3 17m13.5 2.5L21 17"/>',
  expand: '<path d="M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6"/>',
  help: '<circle cx="12" cy="12" r="9.4"/><path d="M9 9a3 3 0 1 1 4.5 2.6Q12 12.4 12 14m0 3v.15"/>',
  roll: '<rect x="3.5" y="3.5" width="17" height="17" rx="3" transform="rotate(-12 12 12)"/><path stroke-width="3" d="M7.2 9h.01M15 7.2h.01M12 12h.01M9 16.8h.01M16.8 15h.01"/>',
  refresh: '<path d="M20 4v6h-6M4 20v-6h6M4.4 9a8 8 0 0 1 15-1l.6 2m0 5a8 8 0 0 1-15 1l-1-2"/>',
  pin: '<path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="2.7"/>',
  height: '<path d="M2 20 10.5 4 19 20ZM14 10l2-3 6 13h-3M7 11l3 1.8 2-2 3 2"/>',
  slope: '<path d="M2 20h19V5L2 20Zm8 0a8 8 0 0 0-1.7-5"/>',
  fps: '<path stroke-width="3" d="M4 19v-4M9 19v-8m5 8V7m5 12V3"/>',
  close: '<path d="M5 5l14 14M5 19 19 5"/>',
  layers: '<path d="m2 8 10-5 10 5-10 5zM2 12l10 5 10-5M2 16l10 5 10-5"/>',
  left: '<path d="M15 5l-7 7 7 7"/>',
}

export function initIcons() {
  document.querySelectorAll<HTMLElement>('[data-icon]').forEach(element => {
    const key = element.dataset.icon as keyof typeof shapes
    element.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + shapes[key] + '</svg>'
  })
}
