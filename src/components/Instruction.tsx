/** Let WebKit wrap short Chinese instructions at clause and sentence boundaries. */
export default function Instruction({ children }: { children: string }) {
  const clauses = children.match(/[^，。？]+[，。？]?|[，。？]/g);
  if (!clauses || clauses.length < 2) return <>{children}</>;
  return (
    <>
      {clauses.map((clause, i) => (
        <span className="instruction-clause" key={i}>{clause}</span>
      ))}
    </>
  );
}
