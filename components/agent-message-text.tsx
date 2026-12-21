import { Fragment, type ReactNode } from "react";

function isSafeHref(href: string): boolean {
  if (/[\s\\]/.test(href)) return false;
  if (href.startsWith("/")) return !href.startsWith("//");
  return /^https?:\/\//i.test(href) && URL.canParse(href);
}

function renderInline(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let end = 0;

  for (const match of text.matchAll(/\[([^\[\]]+)\]\(((?:[^()\s]|\([^()\s]*\))+)\)|\*\*([^*]+)\*\*/g)) {
    const [raw, label, href, bold] = match;
    nodes.push(text.slice(end, match.index));
    if (href && isSafeHref(href)) {
      nodes.push(
        <a key={match.index} href={href} target="_blank" rel="noopener noreferrer" className="text-[#384a3a] underline underline-offset-2">
          {label}
        </a>,
      );
    } else if (bold) {
      nodes.push(<strong key={match.index}>{bold}</strong>);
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
