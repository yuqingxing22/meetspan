/** WebKit's keep-all treats both sides of a Chinese comma as one word. */
export default function Instruction({ children }: { children: string }) {
  const comma = children.indexOf("，");
  if (comma < 0) return <>{children}</>;
  return (
    <>
      <span className="instruction-clause">{children.slice(0, comma + 1)}</span>
      <span className="instruction-clause">{children.slice(comma + 1)}</span>
    </>
  );
}
