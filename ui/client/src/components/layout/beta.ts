export const isBetaHost = () => window.location.hostname.startsWith('beta.');

/** The current page on the stable host. */
export const classicUrl = () => {
  const { protocol, host, pathname, search } = window.location;
  return `${protocol}//${host.replace(/^beta\./, '')}${pathname}${search}`;
};
