'use strict';

// Static UI illustration geometry. Course names and link data are escaped by the caller.
const icons = {
  photo:'<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="9" r="2"/><path d="M3 18l5-5 4 3 4-5 5 6"/>',
  overview:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  briefcase:'<rect x="2" y="7" width="20" height="14" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M2 12q10 4 20 0M12 13v3"/>',
  pin:'<path d="M19 10c0 5-7 12-7 12S5 15 5 10a7 7 0 1 1 14 0Z"/><circle cx="12" cy="10" r="2.5"/>',
  phone:'<path d="M7 3H4c-1 0-2 1-2 2 0 9 8 17 17 17 1 0 2-1 2-2v-3l-5-2-2 2c-3-1-6-4-7-7l2-2Z"/>',
  arrow:'<path d="M4 12h16m-7-7 7 7-7 7"/>',
  back:'<path d="M20 12H4m7-7-7 7 7 7"/>',
  book:'<path d="M12 6Q8 2 2 4v15q6-2 10 2 4-4 10-2V4q-6-2-10 2v15M5.5 8l3 .6m-3 3.4 3 .6m7-4 3-.6m-3 4.6 3-.6"/>',
  teacher:'<path d="m1 8 11-5 11 5-11 5L1 8Zm4 2v6q7 6 14 0v-6m3-1v7m0 1v2"/>',
  live:'<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8m-4-4v4m-2-14 5 3-5 3z"/>',
  conversation:'<path d="M15 12a5 5 0 0 0 3-5c0-3-3-5-8-5S2 4 2 8c0 2 1 3 3 4l-1 4 5-3m1 3c0 3 2 5 7 4l4 2-1-3c4-3 2-8-4-8-3 0-6 2-6 5Z"/>',
  time:'<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
  people:'<circle cx="9" cy="8" r="4"/><path d="M2 21v-2a6 5 0 0 1 6-5h2a6 5 0 0 1 6 5v2M16 4a4 4 0 0 1 0 8m2 3q4 1 4 6"/>',
  calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4m8-4v4M3 10h18M8 15l3 3 5-5"/>'
};
function icon(id) {
  return '<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+ icons[id] +'</svg>';
}
const google = `<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path fill="#4285F4" d="M23.5 12.27c0-.8-.07-1.57-.2-2.32H12v4.4h6.44a5.5 5.5 0 0 1-2.39 3.59v3.01h3.88c2.27-2.1 3.57-5.18 3.57-8.68Z"/><path fill="#34A853" d="M12 24c3.24 0 5.96-1.07 7.94-2.93l-3.89-3.02c-3.81 2.57-9.11.91-10.48-3.64H1.55v3.11A12 12 0 0 0 12 24Z"/><path fill="#FBBC05" d="M5.57 14.41a7.23 7.23 0 0 1 0-4.82V6.48H1.55a12 12 0 0 0 0 11.04Z"/><path fill="#EA4335" d="M12 4.75c1.76 0 3.35.6 4.6 1.8L20.05 3.1A11.6 11.6 0 0 0 12 0 12 12 0 0 0 1.55 6.48l4.02 3.11C6.5 6.81 9 4.75 12 4.75Z"/></svg>`;
// Pocket-size line drawings for the language browser.
const art = {
  english:'M19 42V17h14v25M17 17h18l-4-4-5-10-5 10Zm9-14V1m-7 30h14m-11 3v7m4-7v7m4-7v7M26 19a5 5 0 1 0 .01 10 5 5 0 1 0-.01-10ZM26 21v3l2 1m-9 7H8v10m25-14h11v14m-32-6v3m4-3v3m21-6v6m4-6v6',
  french:'M26 2v5m-2 0h4q1 22 14 35h-8c-2-9-14-9-16 0h-8Q23 29 24 7Zm-7 24h18m-19 3h20m-15-11h10m-9-3h8m-5 5-3 5m5-5 3 5',
  german:'M7 42V19h38v23M4 19h44v-4H4ZM8 15v-3h36v3M11 22v17m5-17v17m6-17v17m8-17v17m6-17v17m5-17v17M6 39h40M20 12l-3-6 6 3 3-6 3 6 6-3-3 6',
  spanish:'M6 42V28h40v14M10 28l2-17 2 17m4 0 3-24 3 24m4 0 3-24 3 24m4 0 2-17 2 17M21 12v5m10-5v5M20 42v-5l6-5 6 5v5m-22-8v4m5-4v4m22-4v4m5-4v4M26 24v-6m-2 2h4',
  italian:'M5 42V20q16-8 42-12v34M5 26l42-10M5 34l42-8M9 30v-2m6 1v-3m6 2v-4m7 2v-4m7 3v-5m7 4v-5M10 42v-4a2 2 0 0 1 4 0v4m5 0v-6a2 2 0 0 1 4 0v6m5 0v-7a2 2 0 0 1 4 0v7m5 0v-8a2 2 0 0 1 4 0v8',
  portuguese:'M8 42V26h15V12h17v30M20 12V7h4v2h5V7h5v2h4V7h5v5ZM8 27l-3-5h6v2h5v-2h7m5-5v5m6-5v5m-6 7v5m6-5v5M13 42v-8a2 2 0 0 1 4 0v8',
  russian:'M10 42V26h8v16m16 0V26h8v16M20 42V18h12v24M21 18Q16 13 26 4q10 9 5 14ZM26 4V1M10 26q-4-4 4-11 8 7 4 11m16 0q-4-4 4-11 8 7 4 11M24 42v-8a2 2 0 0 1 4 0v8M26 23v4m-12 5v4m24-4v4',
  japanese:'M3 10q23 5 46 0l-2 5H5ZM7 23h38M15 16l-3 26m5 0 3-26m12 0 3 26m5 0-3-26M24 16v7m4-7v7M7 38h13m12 0h13',
  chinese:'M26 3v4q-4 8-19 8l6 4h26l6-4q-15 0-19-8ZM15 19v6l-9 4h40l-9-4v-6M12 29v13m28-13v13m-20 0V32h12v10M21 22v3m10-3v3',
  korean:'M6 31v11m40-11v11M4 31l6-6h32l6 6ZM9 25v-6m34 6v-6M3 14q23 5 46 0l-6 5H9ZM12 15l9-7h10l9 7M15 31v11m22-11v11m-15 0v-6h8v6M20 20v4m12-4v4',
  hindi:'M10 42V22h32v20M16 22v-5h20v5M18 17Q12 12 26 5q14 7 8 12M26 5V1M20 42v-9q6-11 12 0v9m-18-14v8m24-8v8M4 42V17m44 0v25M2 18l2-6 2 6m40 0 2-6 2 6',
  turkish:'M13 42V21h26v21M14 21a12 12 0 0 1 24 0M26 9V4M7 42V7l-2 6h4m36 29V7l-2 6h4M4 23h6m32 0h6M18 26v4m8-4v4m8-4v4m-11 12v-5a3 3 0 0 1 6 0v5',
  arabic:'M4 42L20 14l16 28M20 14l16 12 12 16M17 42l9-17M5 13h6m-3-3v6M38 6a5 5 0 1 0 .1 10 5 5 0 1 0-.1-10',
  persian:'M5 42V21h42v21M10 21V7h4v14m24 0V7h4v14M17 21V13h18v8M18 42V30q8-12 16 0v12m-25-16h5v7H9Zm29 0h5v7h-5Z',
  uzbek:'M5 42V10h5v32m32 0V10h5v32M10 23h32M14 23q-4-11 12-15 16 4 12 15M26 8V3m-8 39V31q8-8 16 0v11m-21-9v5m26-5v5',
  urdu:'M15 42l6-10 4-22h2l4 22 6 10M26 10V3M20 24h12m-13 4h14m-17 8h20M6 42l8-9 6 4m12 0 6-4 8 9'
};
function landmark(id) {
  if (!Object.hasOwn(art,id)) return icon('book');
  return '<svg width="66" height="54" viewBox="0 0 52 46" aria-hidden="true" fill="none"><circle cx="26" cy="25" r="20" fill="var(--wash)"/><path d="'+art[id]+' M3 42h46" stroke="currentColor" stroke-width="1.65" stroke-linejoin="round" stroke-linecap="round"/></svg>';
}
export {icon,google,landmark};
