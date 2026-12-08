// Applies the saved colour theme before the first paint. An external file, because the
// production Content Security Policy does not allow inline scripts.
try {
  if (localStorage.getItem('brownout:theme') === 'light') {
    document.documentElement.classList.replace('dark', 'light');
  }
} catch {
  // Storage unavailable: keep the default dark theme.
}
