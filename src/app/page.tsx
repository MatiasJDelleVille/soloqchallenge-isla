import LolLeaderboard from "@/components/LolLeaderboard";

export default function Home() {
  return (
    <LolLeaderboard
      tab="/"
      title="SoloQChallenge en la Isla"
      subtitle="Progreso del grupo en el SoloQ Challenge"
      playersApi="/api/players"
    />
  );
}
