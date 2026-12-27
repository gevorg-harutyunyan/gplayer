const svg = d => `<svg viewBox="0 0 24 24" fill="currentColor">${d}</svg>`;
const line = d => `<g fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${d}</g>`;
const SPK = '<path d="M4 9.3v5.4c0 .4.3.7.7.7H8l4.2 3.7c.5.4 1.1.1 1.1-.5V5.4c0-.6-.6-.9-1.1-.5L8 8.6H4.7c-.4 0-.7.3-.7.7z"/>';
const ICON = {
  play: svg('<path d="M7 4.6v14.8c0 .8.9 1.3 1.5.8l11-7.4c.6-.4.6-1.2 0-1.6l-11-7.4c-.6-.5-1.5 0-1.5.8z"/>'),
  pause: svg('<rect x="6" y="4.5" width="4.2" height="15" rx="1"/><rect x="13.8" y="4.5" width="4.2" height="15" rx="1"/>'),
  replay: svg(line('<path d="M5.2 8.2A8 8 0 1 1 4 12.6"/><path d="M4.6 3.8v4.7h4.7"/>')),
  next: svg('<path d="M5.5 5.6v12.8c0 .6.7 1 1.2.6l8.6-6.4c.4-.3.4-.9 0-1.2L6.700 5c-.5-.4-1.200 0-1.200.6z"/><rect x="16.500" y="5" width="2.200" height="14" rx=".8"/>'),
  prev: svg('<g transform="matrix(-1 0 0 1 24 0)"><path d="M5.5 5.6v12.8c0 .6.7 1 1.2.6l8.6-6.4c.4-.3.4-.9 0-1.2L6.7 5c-.5-.4-1.2 0-1.2.6z"/><rect x="16.5" y="5" width="2.2" height="14" rx=".8"/></g>'),
  volHigh: svg(SPK + line('<path d="M16 9a4.300 4.300 0 0 1 0 6M18.300 6.500a7.900 7.900 0 0 1 0 11"/>')),
  volLow: svg(SPK + line('<path d="M16 9a4.3 4.3 0 0 1 0 6"/>')),
  volOff: svg(SPK + line('<path d="M16.300 9.700l4.600 4.600M20.900 9.700l-4.600 4.600"/>')),
  cc: svg(line('<rect x="3" y="5" width="18" height="14" rx="2.500"/><path d="M6.500 11h4M13.500 11h4M6.500 14.800h7M16.500 14.800h1"/>')),
  gear: svg(line('<circle cx="12" cy="12" r="3"/><path d="M12 3v2.600M12 18.400V21M3 12h2.600M18.400 12H21M5.640 5.640l1.840 1.840M16.520 16.520l1.840 1.840M18.360 5.640l-1.840 1.840M7.480 16.520l-1.840 1.840"/><circle cx="12" cy="12" r="6.300"/>')),
  mini: svg(line('<rect x="3" y="5" width="18" height="14" rx="2"/>') + '<rect x="12" y="11.500" width="6.500" height="5" rx=".8"/>'),
  full: svg(line('<path d="M4 9V5h5M15 5h5v4M20 15v4h-5M9 19H4v-4"/>')),
  exitFull: svg(line('<path d="M9 4.500V9H4M20 9h-5V4.500M15 19.500V15h5M4 15h5v4.500"/>'))
};
