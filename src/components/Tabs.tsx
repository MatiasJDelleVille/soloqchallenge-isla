import Link from "next/link";

const TABS = [
  { href: "/", label: "SoloQ" },
  // Temporary, for the tournament. See src/app/soloboom.
  { href: "/soloboom", label: "SoloBoom" },
  { href: "/tft", label: "TFT" },
] as const;

export default function Tabs({ active }: { active: (typeof TABS)[number]["href"] }) {
  return (
    <nav className="flex gap-1 mb-6 border-b border-white/10">
      {TABS.map((tab) => (
        <Link
          key={tab.href}
          href={tab.href}
          aria-current={tab.href === active ? "page" : undefined}
          className={`-mb-px border-b-2 px-4 py-2 text-sm font-medium transition ${
            tab.href === active
              ? "border-emerald-400 text-white"
              : "border-transparent text-white/40 hover:text-white"
          }`}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
