/**
 * Lightweight, deterministic Markdown <-> Tiptap HTML converter.
 * Keeps `task.details` stored as pure, standard Markdown while enabling
 * true WYSIWYG editing with headings, lists, checklists, links, code, and inline images.
 */

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function sanitizeUrl(raw: string): string {
  const trimmed = raw.trim();
  if (/^(https?:|mailto:|\/api\/v1\/attachments\/|data:image\/|\.?\/)/i.test(trimmed)) {
    return trimmed;
  }
  return '';
}

function renderInlineMarkdown(line: string): string {
  const tokens: string[] = [];
  const stash = (html: string): string => {
    const idx = tokens.push(html) - 1;
    return `@@MDTOKEN_${idx}@@`;
  };

  let out = line;

  // Inline code first so markdown syntax inside backticks is untouched
  out = out.replace(/`([^`]+)`/g, (_m, code: string) => stash(`<code>${escapeHtml(code)}</code>`));

  // Images: ![alt](url)
  out = out.replace(
    /!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)/g,
    (_m, alt: string, url: string) => {
      const safeUrl = sanitizeUrl(url);
      if (!safeUrl) {
        return escapeHtml(alt);
      }
      return stash(`<img src="${escapeHtml(safeUrl)}" alt="${escapeHtml(alt)}" />`);
    },
  );

  // Links: [label](url)
  out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label: string, url: string) => {
    const safeUrl = sanitizeUrl(url);
    if (!safeUrl) {
      return escapeHtml(label);
    }
    return stash(
      `<a href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a>`,
    );
  });

  // Escape remaining raw HTML before applying inline emphasis
  out = escapeHtml(out);
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/~~([^~]+)~~/g, '<s>$1</s>');
  out = out.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');

  // Restore stashed tokens
  return out.replace(/@@MDTOKEN_(\d+)@@/g, (_m, rawIdx: string) => tokens[Number(rawIdx)] ?? '');
}

export function markdownToEditorHtml(markdown: string): string {
  const normalized = markdown.replace(/\r\n/g, '\n').trim();
  if (!normalized) {
    return '<p></p>';
  }

  const lines = normalized.split('\n');
  const htmlParts: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i] ?? '';

    // Fenced code block
    const fenceMatch = /^```(\w*)\s*$/.exec(line);
    if (fenceMatch) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !/^```\s*$/.test(lines[i] ?? '')) {
        codeLines.push(lines[i] ?? '');
        i += 1;
      }
      if (i < lines.length) {
        i += 1;
      }
      htmlParts.push(`<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
      continue;
    }

    // Blank line
    if (!line.trim()) {
      i += 1;
      continue;
    }

    // Horizontal rule
    if (/^(?:---|\*\*\*|___)\s*$/.test(line.trim())) {
      htmlParts.push('<hr />');
      i += 1;
      continue;
    }

    // Heading (#, ##, ###)
    const headingMatch = /^(#{1,3})\s+(.+)$/.exec(line);
    if (headingMatch) {
      const level = headingMatch[1]?.length ?? 2;
      htmlParts.push(`<h${level}>${renderInlineMarkdown(headingMatch[2] ?? '')}</h${level}>`);
      i += 1;
      continue;
    }

    // Blockquote
    if (/^>\s?/.test(line)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i] ?? '')) {
        quoteLines.push((lines[i] ?? '').replace(/^>\s?/, ''));
        i += 1;
      }
      htmlParts.push(
        `<blockquote><p>${quoteLines.map((l) => renderInlineMarkdown(l)).join('<br />')}</p></blockquote>`,
      );
      continue;
    }

    // Task list: - [ ] / - [x]
    if (/^\s*[-*]\s+\[([ xX])\]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*]\s+\[([ xX])\]\s+/.test(lines[i] ?? '')) {
        const match = /^\s*[-*]\s+\[([ xX])\]\s+(.*)$/.exec(lines[i] ?? '');
        const checked = (match?.[1] ?? ' ').toLowerCase() === 'x';
        const content = renderInlineMarkdown(match?.[2] ?? '');
        items.push(
          `<li data-type="taskItem" data-checked="${checked ? 'true' : 'false'}"><p>${content}</p></li>`,
        );
        i += 1;
      }
      htmlParts.push(`<ul data-type="taskList">${items.join('')}</ul>`);
      continue;
    }

    // Bullet list
    if (/^\s*[-*+]\s+/.test(line)) {
      const items: string[] = [];
      while (
        i < lines.length &&
        /^\s*[-*+]\s+/.test(lines[i] ?? '') &&
        !/^\s*[-*]\s+\[([ xX])\]\s+/.test(lines[i] ?? '')
      ) {
        const content = (lines[i] ?? '').replace(/^\s*[-*+]\s+/, '');
        items.push(`<li><p>${renderInlineMarkdown(content)}</p></li>`);
        i += 1;
      }
      htmlParts.push(`<ul>${items.join('')}</ul>`);
      continue;
    }

    // Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i] ?? '')) {
        const content = (lines[i] ?? '').replace(/^\s*\d+\.\s+/, '');
        items.push(`<li><p>${renderInlineMarkdown(content)}</p></li>`);
        i += 1;
      }
      htmlParts.push(`<ol>${items.join('')}</ol>`);
      continue;
    }

    // Standalone image line (render cleanly as top-level img node for Tiptap Image extension)
    const standaloneImg = /^!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)\s*$/.exec(line.trim());
    if (standaloneImg) {
      const safeUrl = sanitizeUrl(standaloneImg[2] ?? '');
      if (safeUrl) {
        htmlParts.push(
          `<img src="${escapeHtml(safeUrl)}" alt="${escapeHtml(standaloneImg[1] ?? '')}" />`,
        );
        i += 1;
        continue;
      }
    }

    // Paragraph (coalesce consecutive plain lines)
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      (lines[i] ?? '').trim() !== '' &&
      !/^(?:```|#{1,3}\s|>\s?|\s*[-*+]\s+|\s*\d+\.\s+|(?:---|\*\*\*|___)\s*$)/.test(lines[i] ?? '')
    ) {
      paraLines.push(renderInlineMarkdown(lines[i] ?? ''));
      i += 1;
    }
    if (paraLines.length > 0) {
      htmlParts.push(`<p>${paraLines.join('<br />')}</p>`);
    }
  }

  return htmlParts.join('') || '<p></p>';
}

function serializeInlineNodes(node: Node): string {
  if (node.nodeType === 3) {
    return node.textContent ?? '';
  }
  if (node.nodeType !== 1) {
    return '';
  }
  const el = node as Element;
  const tag = el.tagName.toLowerCase();
  const inner = Array.from(el.childNodes).map(serializeInlineNodes).join('');

  switch (tag) {
    case 'strong':
    case 'b':
      return inner ? `**${inner}**` : '';
    case 'em':
    case 'i':
      return inner ? `*${inner}*` : '';
    case 's':
    case 'del':
    case 'strike':
      return inner ? `~~${inner}~~` : '';
    case 'code':
      return inner ? `\`${inner}\`` : '';
    case 'a': {
      const href = el.getAttribute('href') ?? '';
      return href ? `[${inner || href}](${href})` : inner;
    }
    case 'img': {
      const src = el.getAttribute('src') ?? '';
      const alt = el.getAttribute('alt') ?? '';
      return src ? `![${alt}](${src})` : '';
    }
    case 'br':
      return '\n';
    default:
      return inner;
  }
}

function serializeBlockElement(el: Element): string {
  const tag = el.tagName.toLowerCase();

  if (tag === 'h1' || tag === 'h2' || tag === 'h3') {
    const level = Number(tag.slice(1));
    const text = Array.from(el.childNodes).map(serializeInlineNodes).join('').trim();
    return text ? `${'#'.repeat(level)} ${text}` : '';
  }

  if (tag === 'p') {
    return Array.from(el.childNodes).map(serializeInlineNodes).join('').trimEnd();
  }

  if (tag === 'img') {
    const src = el.getAttribute('src') ?? '';
    const alt = el.getAttribute('alt') ?? '';
    return src ? `![${alt}](${src})` : '';
  }

  if (tag === 'hr') {
    return '---';
  }

  if (tag === 'pre') {
    const code = el.textContent ?? '';
    return `\`\`\`\n${code.replace(/\n$/, '')}\n\`\`\``;
  }

  if (tag === 'blockquote') {
    const body = Array.from(el.children).map(serializeBlockElement).filter(Boolean).join('\n');
    return body
      .split('\n')
      .map((line) => `> ${line}`)
      .join('\n');
  }

  if (tag === 'ul') {
    const isTaskList = el.getAttribute('data-type') === 'taskList';
    return Array.from(el.children)
      .filter((child) => child.tagName.toLowerCase() === 'li')
      .map((li) => {
        const text = Array.from(li.childNodes)
          .filter((n) => !(n.nodeType === 1 && (n as Element).tagName.toLowerCase() === 'label'))
          .map((n) =>
            n.nodeType === 1 && (n as Element).tagName.toLowerCase() === 'div'
              ? Array.from(n.childNodes).map(serializeInlineNodes).join('')
              : serializeInlineNodes(n),
          )
          .join('')
          .trim();
        if (isTaskList || li.getAttribute('data-type') === 'taskItem') {
          const checked = li.getAttribute('data-checked') === 'true';
          return `- [${checked ? 'x' : ' '}] ${text}`;
        }
        return `- ${text}`;
      })
      .join('\n');
  }

  if (tag === 'ol') {
    return Array.from(el.children)
      .filter((child) => child.tagName.toLowerCase() === 'li')
      .map((li, index) => {
        const text = Array.from(li.childNodes).map(serializeInlineNodes).join('').trim();
        return `${index + 1}. ${text}`;
      })
      .join('\n');
  }

  return Array.from(el.childNodes).map(serializeInlineNodes).join('').trim();
}

export function editorHtmlToMarkdown(html: string): string {
  const trimmed = html.trim();
  if (!trimmed || trimmed === '<p></p>') {
    return '';
  }

  if (typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(trimmed, 'text/html');
    const blocks: string[] = [];
    for (const child of Array.from(doc.body.children)) {
      const md = serializeBlockElement(child);
      if (md.trim()) {
        blocks.push(md);
      }
    }
    return blocks.join('\n\n').trim();
  }

  // Fallback for non-DOM environments (Node unit tests)
  return trimmed
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>\s*<p>/gi, '\n\n')
    .replace(/<[^>]+>/g, '')
    .trim();
}
