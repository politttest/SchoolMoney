import { ChatView } from '../../features/chat/ChatView';

/** "Kontakt na linii Admin – Skarbnik danej klasy". */
export function AdminContactPage() {
  return <ChatView basePath="/admin/contact" title="Kontakt ze Skarbnikami" subtitle="Wiadomości między administratorem a skarbnikami klas" />;
}
