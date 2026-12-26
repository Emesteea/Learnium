/**
 * Note HTML sanitiser adapted from Chess Notebook. Batch 2 syllabus notes
 * store plain text; this helper remains available if HTML is present.
 */
export function sanitizeRichText(html = "") {
  const value = String(html ?? "");
  if (typeof DOMParser === "undefined") {
    return value
      .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, "")
      .replace(/<[^>]+>/g, "");
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(value, "text/html");
  const allowed = new Set([
    "P",
    "BR",
    "STRONG",
    "B",
    "EM",
    "I",
    "U",
    "H2",
    "H3",
    "UL",
    "OL",
    "LI",
    "A",
    "BLOCKQUOTE",
    "IMG",
  ]);

  const cleanNode = (node) => {
    [...node.childNodes].forEach((child) => {
      if (child.nodeType !== Node.ELEMENT_NODE) return;
      if (!allowed.has(child.tagName)) {
        child.replaceWith(...child.childNodes);
        return;
      }
      if (child.tagName === "IMG") {
        const src = child.getAttribute("src") || "";
        const safeImage = /^data:image\/(png|jpeg|gif|webp);base64,/i.test(src);
        if (!safeImage) {
          child.remove();
          return;
        }
        const alt = child.getAttribute("alt") || "";
        [...child.attributes].forEach((attr) => child.removeAttribute(attr.name));
        child.setAttribute("src", src);
        if (alt) child.setAttribute("alt", alt);
        return;
      }
      if (child.tagName === "A") {
        const href = child.getAttribute("href") || "";
        [...child.attributes].forEach((attr) => child.removeAttribute(attr.name));
        if (/^(https?:|mailto:)/i.test(href)) {
          child.setAttribute("href", href);
          child.setAttribute("rel", "noopener noreferrer");
        }
      } else {
        [...child.attributes].forEach((attr) => child.removeAttribute(attr.name));
      }
      cleanNode(child);
    });
  };

  cleanNode(doc.body);
  return doc.body.innerHTML;
}

export function plainTextFromHtml(html = "") {
  if (typeof document === "undefined") {
    return String(html ?? "")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }
  const node = document.createElement("div");
  node.innerHTML = sanitizeRichText(html);
  return (node.textContent || "").replace(/\s+/g, " ").trim();
}
