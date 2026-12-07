// Built only for the static production site. No account HTTP requests.
const anonymous = Object.freeze({ user: null, saved: [], error: '' });
export function PersonalProvider({ children }) { return children; }
export function usePersonal() { return anonymous; }
export function HeaderAccount() { return null; }
export function SaveButton() { return null; }
export function MyDashboard() { return null; }
