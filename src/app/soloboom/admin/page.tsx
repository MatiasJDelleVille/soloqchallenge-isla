import PlayersAdmin from "@/components/PlayersAdmin";

export default function SoloBoomAdmin() {
  return (
    <PlayersAdmin
      api="/api/soloboom/players"
      title="Admin SoloBoom"
      subtitle="Agregar o sacar jugadores del torneo"
    />
  );
}
