(() => {
  "use strict";

  if (window.location.origin !== "https://api.lightwavetech.cn") return;

  // These are the preference keys used by New API v1.0.0-rc.52.
  const appearance = {
    mode: "system",
    preset: "underground",
    font: "sans",
    radius: "xl",
    scale: "sm",
    "content-layout": "full",
  };

  try {
    for (const [name, value] of Object.entries(appearance)) {
      window.localStorage.setItem(`newapi:theme:v1:${name}`, value);
    }
  } catch {
    // Browsers that block storage can still load the console.
  }

  const layout = {
    layout_variant: "sidebar",
    layout_collapsible: "icon",
    sidebar_state: "false",
    dir: "ltr",
  };

  for (const [name, value] of Object.entries(layout)) {
    document.cookie = `${name}=${value}; Path=/; Max-Age=604800; SameSite=Strict; Secure`;
  }
})();
