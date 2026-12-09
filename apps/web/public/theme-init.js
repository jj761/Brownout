// Runs in <head> before the first paint. An external file, because the production Content
// Security Policy does not allow inline scripts.
// 1. Applies the saved colour theme (light unless dark was chosen).
// 2. Marks the page for the landing hero's one-time entrance: the hero's words wait under
//    html.m-enter and rise once; html.m-enter-done ends it, so it never replays in the session.
try {
  if (localStorage.getItem('brownout:theme') === 'dark') {
    document.documentElement.classList.replace('light', 'dark');
  }
} catch {
  // Storage unavailable: keep the default light theme.
}
document.documentElement.classList.add('m-enter');
setTimeout(() => document.documentElement.classList.add('m-enter-done'), 1400);
