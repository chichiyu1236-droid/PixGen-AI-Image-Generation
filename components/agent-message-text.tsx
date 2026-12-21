import { Fragment, type ReactNode } from "react";

function isSafeHref(href: string): boolean {
  if (/[\s\\]/.test(href)) return false;
  if (href.startsWith("/")) return !href.startsWith("//");
  if (!/^https?:\/\//i.test(href)) return false;
  try {
    const parsed = new URL(href);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

function trimBareHref(text: string): string {
  let depth = 0;
  let end = text.length;
  for (const paren of text.matchAll(/[()]/g)) {
    depth += paren[0] === "(" ? 1 : -1;
    if (depth < 0) {
      end = paren.index;
      break;
    }
  }
  return text.slice(0, end).replace(/[.,;:!?]+$/, "");
}

function MessageLink({ href, label, bare }: { href: string; label: string; bare?: boolean }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={`text-[#384a3a] underline underline-offset-2${bare ? " break-all" : ""}`}
    >
      {label}
    </a>
  );
}

function renderInline(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let end = 0;

  for (const match of text.matchAll(/!?\[(?<label>[^\[\]]*)\]\((?<href>(?:[^()\s]|\([^()\s]*\))+)\)|\*\*(?<bold>[^*]+)\*\*|(?<bare>https?:\/\/[^\s<>"'`*，。、“”‘’；！？：（）]+)/gi)) {
    const [raw] = match;
    const { label, href, bold, bare } = match.groups ?? {};
    nodes.push(text.slice(end, match.index));
    if (href && isSafeHref(href)) {
      nodes.push(<MessageLink key={match.index} href={href} label={label || "查看图片"} />);
    } else if (bold) {
      nodes.push(<strong key={match.index}>{renderInline(bold)}</strong>);
    } else if (bare) {
      const url = trimBareHref(bare);
      if (isSafeHref(url)) {
        const storage = new URL(url).pathname.startsWith("/storage/v1/object/public/generated-images/");
        nodes.push(<MessageLink key={match.index} href={url} label={storage ? "查看原图" : url} bare />);
        nodes.push(bare.slice(url.length));
      } else {
        nodes.push(raw);
      }
    } else {
      nodes.push(raw);
    }
    end = match.index + raw.length;
  }

  nodes.push(text.slice(end));
  return nodes;
}

export function AgentMessageText({ text }: { text: string }) {
  const blocks = text.split(/((?:^- .+(?:\r?\n|$))+)/m);
  return blocks.map((block, index) => (
    index % 2 === 1 ? (
      <ul className="list-disc pl-5" key={index}>
        {block.trimEnd().split(/\r?\n/).map((line, item) => <li key={item}>{renderInline(line.slice(2))}</li>)}
      </ul>
    ) : (
      <Fragment key={index}>
        {block.split(/\r?\n/).map((line, row) => <Fragment key={row}>{row > 0 ? "\n" : null}{renderInline(line)}</Fragment>)}
      </Fragment>
    )
  ));
}
