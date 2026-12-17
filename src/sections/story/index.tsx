/** STUB story sections. Phase 5 owns src/sections/story/** and keeps the default export + the anchor ids. */
const items = [
  ['how', 'How it works'], ['privacy', 'What stays private'], ['rules', 'Draw rules and dropout repair'],
  ['aws', 'Built on AWS'], ['faq', 'Questions'],
];
export default function Story() {
  return (
    <>
      {items.map(([id, title]) => (
        <section key={id} id={id} aria-labelledby={`${id}-h`} className="section bg-snow/60">
          <div className="wrap"><h2 id={`${id}-h`} className="font-display text-[length:var(--fs-h2)] font-black">{title}</h2>
            <p className="mt-4 max-w-prose opacity-70">Placeholder, Phase 5 fills this in.</p></div>
        </section>
      ))}
    </>
  );
}
