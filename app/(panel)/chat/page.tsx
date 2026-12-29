import { Chat } from "@/components/chat";

export default function ChatPage() {
  return (
    <div className="space-y-3">
      <div>
        <h1 className="text-xl font-semibold">Chat con el agente</h1>
        <p className="text-sm text-stone-600">Es el mismo agente que atiende en Telegram; las búsquedas que guardes acá también te avisan allá.</p>
      </div>
      <Chat />
    </div>
  );
}
