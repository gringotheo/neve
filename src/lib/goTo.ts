/** Leave the app for another page (M's sign-in or logout). Its own module so tests can watch it. */
export function goTo(url: string): void {
  window.location.assign(url);
}
