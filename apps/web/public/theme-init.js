// Applies the saved colour theme before the first paint. An external file, because the
// production Content Security Policy does not allow inline scripts.
try {
  if (localStorage.getItem('brownout:theme') === 'dark') {
    document.documentElement.classList.replace('light', 'dark');
  }
} catch {
  // Storage unavailable: keep the default light theme.
}
