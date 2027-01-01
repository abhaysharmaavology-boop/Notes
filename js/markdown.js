function safeLinkUrl(destination) {
  try {
    const url = new URL(destination, document.baseURI);
    if (["http:", "https:", "mailto:"].includes(url.protocol)) {
      return url.href;
    }
  } catch {
    return null;
  }

  return null;
}

function appendInline(parent, text) {
  const pattern =
    /`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)|(\*\*|__)(\S(?:.*?\S)?)\4|(\*|_)(\S(?:.*?\S)?)\6/g;
  let position = 0;
  let match;

  while ((match = pattern.exec(text)) !== null) {
    parent.append(document.createTextNode(text.slice(position, match.index)));

    if (match[1] !== undefined) {
      const code = document.createElement("code");
      code.textContent = match[1];
      parent.append(code);
    } else if (match[2] !== undefined) {
      const href = safeLinkUrl(match[3]);
      if (href) {
        const link = document.createElement("a");
        link.href = href;
        appendInline(link, match[2]);
        parent.append(link);
      } else {
        parent.append(document.createTextNode(match[0]));
      }
    } else if (match[4] !== undefined) {
      const strong = document.createElement("strong");
      appendInline(strong, match[5]);
      parent.append(strong);
    } else {
      const emphasis = document.createElement("em");
      appendInline(emphasis, match[7]);
      parent.append(emphasis);
    }

    position = pattern.lastIndex;
  }

  parent.append(document.createTextNode(text.slice(position)));
}

export function updateChecklistItem(markdown, lineIndex, checked) {
  const lines = String(markdown ?? "").replace(/\r\n?/g, "\n").split("\n");
  const taskLine = /^(\s*(?:[-*+]|\d+[.)])\s+\[)[ xX](\]\s+.*)$/;

  if (!Number.isInteger(lineIndex) || !taskLine.test(lines[lineIndex] || "")) {
    return null;
  }

  lines[lineIndex] = lines[lineIndex].replace(taskLine, `$1${checked ? "x" : " "}$2`);
  return lines.join("\n");
}

export function renderMarkdown(markdown, options = {}) {
  const fragment = document.createDocumentFragment();
  const lines = String(markdown ?? "").replace(/\r\n?/g, "\n").split("\n");
  const onChecklistChange = options.onChecklistChange;
  const checklistDisabledLabel =
    options.checklistDisabledLabel || "Checklist items are read-only.";
  let paragraph = [];
  let list = null;
  let codeLines = null;

  function flushParagraph() {
    if (paragraph.length === 0) return;
    const element = document.createElement("p");
    appendInline(element, paragraph.join(" "));
    fragment.append(element);
    paragraph = [];
  }

  function flushList() {
    list = null;
  }

  function appendCodeBlock() {
    const pre = document.createElement("pre");
    const code = document.createElement("code");
    code.textContent = codeLines.join("\n");
    pre.append(code);
    fragment.append(pre);
    codeLines = null;
  }

  for (const [lineIndex, line] of lines.entries()) {
    if (codeLines !== null) {
      if (/^\s*```/.test(line)) {
        appendCodeBlock();
      } else {
        codeLines.push(line);
      }
      continue;
    }

    if (/^\s*```/.test(line)) {
      flushParagraph();
      flushList();
      codeLines = [];
      continue;
    }

    const heading = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading) {
      flushParagraph();
      flushList();
      const element = document.createElement(`h${heading[1].length}`);
      appendInline(element, heading[2]);
      fragment.append(element);
      continue;
    }

    const listItem = /^\s*(?:([-*+])|(\d+[.)]))\s+(.+)$/.exec(line);
    if (listItem) {
      flushParagraph();
      const type = listItem[2] ? "ol" : "ul";
      if (list && list.tagName.toLowerCase() !== type) {
        flushList();
      }
      if (!list) {
        list = document.createElement(type);
        fragment.append(list);
      }
      const item = document.createElement("li");
      const task = /^\[([ xX])\]\s+(.+)$/.exec(listItem[3]);
      if (task) {
        item.className = "markdown-task-item";
        const label = document.createElement("label");
        label.className = "markdown-task-label";
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.checked = task[1].toLowerCase() === "x";
        checkbox.disabled = typeof onChecklistChange !== "function";
        if (checkbox.disabled) checkbox.title = checklistDisabledLabel;
        if (onChecklistChange) {
          checkbox.addEventListener("change", async function () {
            const checked = checkbox.checked;
            checkbox.disabled = true;
            try {
              const saved = await onChecklistChange(lineIndex, checked);
              if (!saved) checkbox.checked = !checked;
            } catch (error) {
              checkbox.checked = !checked;
              throw error;
            } finally {
              checkbox.disabled = false;
            }
          });
        }

        const text = document.createElement("span");
        appendInline(text, task[2]);
        label.append(checkbox, text);
        item.append(label);
      } else {
        appendInline(item, listItem[3]);
      }
      list.append(item);
      continue;
    }

    if (line.trim() === "") {
      flushParagraph();
      flushList();
      continue;
    }

    flushList();
    paragraph.push(line);
  }

  flushParagraph();
  flushList();
  if (codeLines !== null) appendCodeBlock();

  return fragment;
}
