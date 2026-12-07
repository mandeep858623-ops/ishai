import React, { useState } from 'react';
import { marked, type Token, type Tokens } from 'marked';
import katex from 'katex';
import 'katex/dist/katex.min.css';
import { Check, Copy, ExternalLink } from 'lucide-react';

interface ChatMarkdownRendererProps {
  content: string;
  isDark: boolean;
}

function isSafeExternalUrl(rawHref?: string | null): string | null {
  if (!rawHref) return null;
  try {
    const parsed = new URL(rawHref.trim());
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

// Lightweight XSS-safe token highlighter producing React spans (no dangerouslySetInnerHTML)
const KEYWORDS = new Set([
  'import', 'from', 'export', 'default', 'const', 'let', 'var', 'function', 'return',
  'async', 'await', 'if', 'else', 'for', 'while', 'switch', 'case', 'break', 'continue',
  'try', 'catch', 'finally', 'throw', 'new', 'class', 'extends', 'implements', 'interface',
  'type', 'enum', 'public', 'private', 'protected', 'true', 'false', 'null', 'undefined',
  'def', 'elif', 'lambda', 'yield', 'with', 'as', 'in', 'is', 'not', 'and', 'or', 'pass',
  'select', 'where', 'join', 'group', 'order', 'by', 'insert', 'into', 'values', 'update',
  'delete', 'create', 'table', 'struct', 'impl', 'fn', 'pub', 'use', 'match', 'mut', 'package',
]);

function highlightCodeLine(line: string, isDark: boolean): React.ReactNode[] {
  const tokenRegex =
    /(\/\/.*$|#.*$|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b)/gm;

  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = tokenRegex.exec(line)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(line.slice(lastIndex, match.index));
    }
    const token = match[0];
    let className = '';

    if (token.startsWith('//') || token.startsWith('#')) {
      className = isDark ? 'text-slate-500 italic' : 'text-slate-400 italic';
    } else if (token.startsWith('"') || token.startsWith("'") || token.startsWith('`')) {
      className = isDark ? 'text-emerald-300' : 'text-emerald-700';
    } else if (/^\d/.test(token)) {
      className = isDark ? 'text-amber-300' : 'text-amber-700';
    } else if (KEYWORDS.has(token.toLowerCase()) && (KEYWORDS.has(token) || /^[A-Z]+$/.test(token))) {
      className = isDark ? 'text-violet-300 font-medium' : 'text-violet-700 font-medium';
    } else if (/^[A-Z][A-Za-z0-9_]*$/.test(token)) {
      className = isDark ? 'text-sky-300' : 'text-sky-700';
    }

    nodes.push(
      className ? (
        <span key={keyIdx++} className={className}>
          {token}
        </span>
      ) : (
        <React.Fragment key={keyIdx++}>{token}</React.Fragment>
      )
    );
    lastIndex = match.index + token.length;
  }

  if (lastIndex < line.length) {
    nodes.push(line.slice(lastIndex));
  }
  return nodes.length > 0 ? nodes : [' '];
}

const CodeBlock: React.FC<{ code: string; lang?: string; isDark: boolean }> = ({
  code,
  lang,
  isDark,
}) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback ignored cleanly
    }
  };

  const lines = code.replace(/\n$/, '').split('\n');
  const displayLang = (lang || 'text').trim() || 'text';

  return (
    <div
      className={`my-3 rounded-lg border overflow-hidden text-[13px] ${
        isDark
          ? 'bg-[#0b1120] border-slate-800 text-slate-100'
          : 'bg-slate-900 border-slate-800 text-slate-100'
      }`}
    >
      <div className="flex items-center justify-between px-3.5 py-2 bg-slate-950/70 border-b border-slate-800 text-xs text-slate-400">
        <span className="font-mono uppercase tracking-wider text-[11px]">{displayLang}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 px-2 py-1 rounded text-[11px] text-slate-300 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
        >
          {copied ? (
            <>
              <Check className="w-3.5 h-3.5 text-emerald-400" />
              <span className="text-emerald-400">Copied</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" />
              <span>Copy code</span>
            </>
          )}
        </button>
      </div>
      <pre className="p-3.5 overflow-x-auto leading-relaxed font-mono text-[13px]">
        <code>
          {lines.map((line, i) => (
            <div key={i} className="whitespace-pre">
              {highlightCodeLine(line, true)}
            </div>
          ))}
        </code>
      </pre>
    </div>
  );
};

function renderMathHtml(expr: string, displayMode: boolean): string {
  try {
    return katex.renderToString(expr.trim(), {
      displayMode,
      throwOnError: false,
      strict: false,
      trust: false,
      output: 'htmlAndMathml',
    });
  } catch {
    return expr;
  }
}

/**
 * Splits plain text segment by LaTeX delimiters:
 * Block: $$ ... $$ or \[ ... \]
 * Inline: \( ... \) or $...$ (careful not to match prices like $50 or $12.99)
 */
function renderTextWithMath(text: string, isDark: boolean, keyPrefix: string): React.ReactNode[] {
  const mathPattern =
    /(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$(?!\s)(?:\\.|[^$\n])+?(?<!\s)\$)/g;

  const parts: React.ReactNode[] = [];
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  let seg = 0;

  while ((match = mathPattern.exec(text)) !== null) {
    const token = match[0];
    if (match.index > lastIdx) {
      parts.push(text.slice(lastIdx, match.index));
    }

    const isBlock = token.startsWith('$$') || token.startsWith('\\[');
    let inner = token;
    if (token.startsWith('$$') && token.endsWith('$$')) inner = token.slice(2, -2);
    else if (token.startsWith('\\[') && token.endsWith('\\]')) inner = token.slice(2, -2);
    else if (token.startsWith('\\(') && token.endsWith('\\)')) inner = token.slice(2, -2);
    else if (token.startsWith('$') && token.endsWith('$')) {
      inner = token.slice(1, -1);
      // Skip obvious currency like $100 or $12.50 - $20.00
      if (/^\d[\d,.\s]*$/.test(inner.trim())) {
        parts.push(token);
        lastIdx = match.index + token.length;
        continue;
      }
    }

    const rendered = renderMathHtml(inner, isBlock);
    if (isBlock) {
      parts.push(
        <div
          key={`${keyPrefix}-m-${seg++}`}
          className={`my-3 px-3 py-2.5 rounded-lg overflow-x-auto text-center ${
            isDark ? 'bg-slate-900/70 border border-slate-800' : 'bg-slate-50 border border-slate-200'
          }`}
          dangerouslySetInnerHTML={{ __html: rendered }}
        />
      );
    } else {
      parts.push(
        <span
          key={`${keyPrefix}-m-${seg++}`}
          className="inline-block align-middle px-0.5"
          dangerouslySetInnerHTML={{ __html: rendered }}
        />
      );
    }

    lastIdx = match.index + token.length;
  }

  if (lastIdx < text.length) {
    parts.push(text.slice(lastIdx));
  }
  return parts;
}

function renderInlineTokens(
  tokens: Token[] | undefined,
  isDark: boolean,
  prefix: string
): React.ReactNode {
  if (!tokens || tokens.length === 0) return null;

  return tokens.map((token, idx) => {
    const key = `${prefix}-${idx}`;
    switch (token.type) {
      case 'text': {
        const t = token as Tokens.Text;
        if (t.tokens && t.tokens.length > 0) {
          return <React.Fragment key={key}>{renderInlineTokens(t.tokens, isDark, key)}</React.Fragment>;
        }
        return <React.Fragment key={key}>{renderTextWithMath(t.text, isDark, key)}</React.Fragment>;
      }
      case 'strong': {
        const s = token as Tokens.Strong;
        return (
          <strong key={key} className="font-semibold">
            {renderInlineTokens(s.tokens, isDark, key)}
          </strong>
        );
      }
      case 'em': {
        const em = token as Tokens.Em;
        return (
          <em key={key} className="italic">
            {renderInlineTokens(em.tokens, isDark, key)}
          </em>
        );
      }
      case 'del': {
        const del = token as Tokens.Del;
        return (
          <del key={key} className="line-through opacity-75">
            {renderInlineTokens(del.tokens, isDark, key)}
          </del>
        );
      }
      case 'codespan': {
        const c = token as Tokens.Codespan;
        return (
          <code
            key={key}
            className={`px-1.5 py-0.5 rounded font-mono text-[0.86em] ${
              isDark
                ? 'bg-slate-800 text-sky-300 border border-slate-700/70'
                : 'bg-slate-100 text-slate-900 border border-slate-200'
            }`}
          >
            {c.text}
          </code>
        );
      }
      case 'link': {
        const l = token as Tokens.Link;
        const safeUrl = isSafeExternalUrl(l.href);
        if (!safeUrl) {
          return <span key={key}>{renderInlineTokens(l.tokens, isDark, key)}</span>;
        }
        return (
          <a
            key={key}
            href={safeUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={`inline-flex items-center gap-0.5 underline underline-offset-2 font-medium transition-colors ${
              isDark ? 'text-sky-400 hover:text-sky-300' : 'text-blue-600 hover:text-blue-700'
            }`}
          >
            <span>{renderInlineTokens(l.tokens, isDark, key)}</span>
            <ExternalLink className="w-3 h-3 shrink-0 opacity-75" />
          </a>
        );
      }
      case 'br':
        return <br key={key} />;
      case 'escape':
        return <React.Fragment key={key}>{(token as Tokens.Escape).text}</React.Fragment>;
      default:
        return (
          <React.Fragment key={key}>
            {'raw' in token ? renderTextWithMath(String(token.raw || ''), isDark, key) : null}
          </React.Fragment>
        );
    }
  });
}

function renderBlockToken(token: Token, isDark: boolean, key: string): React.ReactNode {
  switch (token.type) {
    case 'space':
      return null;

    case 'heading': {
      const h = token as Tokens.Heading;
      const content = renderInlineTokens(h.tokens, isDark, key);
      if (h.depth === 1) {
        return (
          <h1 key={key} className="text-xl font-bold tracking-tight mt-4 mb-2 first:mt-0">
            {content}
          </h1>
        );
      }
      if (h.depth === 2) {
        return (
          <h2 key={key} className="text-lg font-bold tracking-tight mt-4 mb-2 first:mt-0">
            {content}
          </h2>
        );
      }
      if (h.depth === 3) {
        return (
          <h3 key={key} className="text-base font-semibold mt-3 mb-1.5 first:mt-0">
            {content}
          </h3>
        );
      }
      return (
        <h4 key={key} className="text-sm font-semibold uppercase tracking-wide opacity-90 mt-3 mb-1">
          {content}
        </h4>
      );
    }

    case 'paragraph': {
      const p = token as Tokens.Paragraph;
      return (
        <p key={key} className="mb-3 last:mb-0 leading-relaxed">
          {renderInlineTokens(p.tokens, isDark, key)}
        </p>
      );
    }

    case 'code': {
      const c = token as Tokens.Code;
      return <CodeBlock key={key} code={c.text} lang={c.lang} isDark={isDark} />;
    }

    case 'blockquote': {
      const bq = token as Tokens.Blockquote;
      return (
        <blockquote
          key={key}
          className={`my-3 pl-4 py-1 border-l-2 italic ${
            isDark
              ? 'border-sky-500/60 text-slate-300 bg-slate-900/40 rounded-r-md pr-3'
              : 'border-blue-500/50 text-slate-700 bg-slate-50 rounded-r-md pr-3'
          }`}
        >
          {bq.tokens.map((child, idx) => renderBlockToken(child, isDark, `${key}-bq-${idx}`))}
        </blockquote>
      );
    }

    case 'list': {
      const list = token as Tokens.List;
      const ListTag = list.ordered ? 'ol' : 'ul';
      return (
        <ListTag
          key={key}
          start={list.ordered && typeof list.start === 'number' ? list.start : undefined}
          className={`my-2.5 pl-6 space-y-1.5 ${list.ordered ? 'list-decimal' : 'list-disc'}`}
        >
          {list.items.map((item, idx) => (
            <li key={`${key}-li-${idx}`} className="leading-relaxed">
              {item.task && (
                <input
                  type="checkbox"
                  checked={Boolean(item.checked)}
                  readOnly
                  className="mr-2 align-middle accent-blue-500"
                />
              )}
              {item.tokens.map((child, cIdx) => {
                if (child.type === 'text' && 'tokens' in child && child.tokens) {
                  return (
                    <React.Fragment key={`${key}-li-${idx}-${cIdx}`}>
                      {renderInlineTokens(child.tokens, isDark, `${key}-li-${idx}-${cIdx}`)}
                    </React.Fragment>
                  );
                }
                if (child.type === 'paragraph') {
                  const p = child as Tokens.Paragraph;
                  return (
                    <span key={`${key}-li-${idx}-${cIdx}`}>
                      {renderInlineTokens(p.tokens, isDark, `${key}-li-${idx}-${cIdx}`)}
                    </span>
                  );
                }
                return renderBlockToken(child, isDark, `${key}-li-${idx}-${cIdx}`);
              })}
            </li>
          ))}
        </ListTag>
      );
    }

    case 'table': {
      const t = token as Tokens.Table;
      return (
        <div
          key={key}
          className={`my-3 overflow-x-auto rounded-lg border ${
            isDark ? 'border-slate-800' : 'border-slate-200'
          }`}
        >
          <table className="w-full border-collapse text-sm text-left">
            <thead className={isDark ? 'bg-slate-900 text-slate-200' : 'bg-slate-100 text-slate-800'}>
              <tr>
                {t.header.map((cell, idx) => (
                  <th
                    key={`${key}-th-${idx}`}
                    style={cell.align ? { textAlign: cell.align } : undefined}
                    className={`px-3.5 py-2.5 font-semibold border-b ${
                      isDark ? 'border-slate-800' : 'border-slate-200'
                    }`}
                  >
                    {renderInlineTokens(cell.tokens, isDark, `${key}-th-${idx}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className={isDark ? 'divide-y divide-slate-800/80' : 'divide-y divide-slate-200'}>
              {t.rows.map((row, rIdx) => (
                <tr
                  key={`${key}-tr-${rIdx}`}
                  className={isDark ? 'hover:bg-slate-900/40' : 'hover:bg-slate-50'}
                >
                  {row.map((cell, cIdx) => (
                    <td
                      key={`${key}-td-${rIdx}-${cIdx}`}
                      style={cell.align ? { textAlign: cell.align } : undefined}
                      className="px-3.5 py-2 align-top"
                    >
                      {renderInlineTokens(cell.tokens, isDark, `${key}-td-${rIdx}-${cIdx}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }

    case 'hr':
      return (
        <hr
          key={key}
          className={`my-4 border-t ${isDark ? 'border-slate-800' : 'border-slate-200'}`}
        />
      );

    case 'html': {
      // Never inject arbitrary raw HTML returned by an LLM; render safely as text
      const htmlTok = token as Tokens.HTML;
      return (
        <pre
          key={key}
          className={`my-2 p-2.5 rounded text-xs font-mono overflow-x-auto ${
            isDark ? 'bg-slate-900 text-slate-300' : 'bg-slate-100 text-slate-800'
          }`}
        >
          {htmlTok.text}
        </pre>
      );
    }

    default:
      return (
        <p key={key} className="mb-2">
          {'raw' in token ? renderTextWithMath(String(token.raw || ''), isDark, key) : null}
        </p>
      );
  }
}

export const ChatMarkdownRenderer: React.FC<ChatMarkdownRendererProps> = ({ content, isDark }) => {
  if (!content) return null;

  // Extract standalone $$ ... $$ block equations before marked.lexer so multiline LaTeX isn't fragmented by paragraph breaks
  const segments = content.split(/(\$\$[\s\S]+?\$\$)/g);

  return (
    <div className={`text-[15px] leading-[1.65] break-words ${isDark ? 'text-slate-100' : 'text-slate-800'}`}>
      {segments.map((seg, sIdx) => {
        if (!seg) return null;
        if (seg.startsWith('$$') && seg.endsWith('$$') && seg.length > 4) {
          const expr = seg.slice(2, -2);
          const rendered = renderMathHtml(expr, true);
          return (
            <div
              key={`blk-math-${sIdx}`}
              className={`my-3 px-3 py-3 rounded-lg overflow-x-auto text-center ${
                isDark ? 'bg-slate-900/70 border border-slate-800' : 'bg-slate-50 border border-slate-200'
              }`}
              dangerouslySetInnerHTML={{ __html: rendered }}
            />
          );
        }

        const tokens = marked.lexer(seg, { gfm: true, breaks: true });
        return (
          <React.Fragment key={`md-seg-${sIdx}`}>
            {tokens.map((tok, tIdx) => renderBlockToken(tok, isDark, `tok-${sIdx}-${tIdx}`))}
          </React.Fragment>
        );
      })}
    </div>
  );
};
