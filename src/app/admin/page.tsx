import PlayersAdmin from "@/components/PlayersAdmin";

export default function Admin() {
  return (
    <PlayersAdmin
      api="/api/players"
      title="Admin"
      subtitle="Agregar o sacar jugadores del tracker"
    />
  );
}
