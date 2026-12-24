/** Fetch a Markdown endpoint and save it as a file (or copy it). */
export const saveMarkdown = async (url: string, filename: string, mode: "download" | "copy" = "download") => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
  const md = await response.text();
  if (mode === "copy") {
    await navigator.clipboard.writeText(md);
    return;
  }
  const href = URL.createObjectURL(new Blob([md], { type: "text/markdown" }));
  const a = document.createElement("a");
  a.href = href;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(href);
};

export const slug = (title: string) =>
  title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "") || "page";
