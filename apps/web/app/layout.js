import './globals.css';

export const metadata = {
  title: 'MAGEA | Gestão do estúdio',
  description: 'Vendas, finanças, estoque e clientes do estúdio de impressão 3D MAGEA.',
};

export default function Layout({ children }) {
  return (
    <html lang="pt-BR">
      <body>{children}</body>
    </html>
  );
}
