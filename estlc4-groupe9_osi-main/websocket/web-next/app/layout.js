import './globals.css';

export const metadata = {
    title: 'ESTLC WhatsApp Web — Messagerie Temps Réel (TD6)',
    description: 'Client Web Next.js façon WhatsApp connecté au serveur Socket.IO + SQLite3 (TD6)',
};

export default function RootLayout({ children }) {
    return (
        <html lang="fr">
            <body>{children}</body>
        </html>
    );
}
