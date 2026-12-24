/* The BulSU seal as the browser tab icon (the pages draw it in the theme's colours: .logo in styles.css). Imported (not read from /public) so the build gives it a file name that changes with the image: browsers
   fetch a new logo straight away instead of keeping the old one for an hour. */
import logo from "./assets/bulsu-logo.png";
export default typeof logo === "string" ? logo : logo.src;   // Next.js gives { src, width, height }, the tests a plain path
