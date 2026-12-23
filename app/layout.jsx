import "@fontsource-variable/onest";
import "@fontsource-variable/unbounded";
import "../src/themes.css";
import "../src/icons3d/icons3d.css";
import "../src/styles.css";
import logo from "../src/logo.js";

export const metadata = {
  title: "ALAB Student Portal",
  robots: { index: false },
  icons: { icon: { url: logo, type: "image/png" } },
};

/* suppressHydrationWarning: the theme is written on <html> in the browser (src/lib/theme.js), which the exported file cannot know. */
export default function RootLayout({ children }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
