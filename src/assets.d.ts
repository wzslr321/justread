// Wrangler's Text rule hands the Worker the built card as a string.
declare module "*.html" {
  const html: string;
  export default html;
}
