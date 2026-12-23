/** Shared by the server layout and the client hook, so it has no "use client". */
export const THEME_KEY = "abwizard.theme";
/** Runs before first paint so the page never flashes the wrong theme. */
export const THEME_SCRIPT = `try{var t=localStorage.getItem("${THEME_KEY}")||"dark";document.documentElement.dataset.theme=t==="system"?(matchMedia("(prefers-color-scheme: light)").matches?"light":"dark"):t}catch(e){}`;
