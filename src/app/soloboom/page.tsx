import LolLeaderboard from "@/components/LolLeaderboard";

// Temporary tournament leaderboard. To remove it: delete this folder and
// api/soloboom, and its entries in Tabs, middleware and lib/refresh.
export default function SoloBoom() {
  return (
    <LolLeaderboard
      tab="/soloboom"
      title="SoloBoom"
      subtitle="Progreso de los jugadores del torneo"
      playersApi="/api/soloboom/players"
    />
  );
}
