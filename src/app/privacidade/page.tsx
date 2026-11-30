import type { Metadata } from "next";

export const metadata: Metadata = {
  title: { absolute: "Política de Privacidade | Ninne CRM" },
  description: "Como a Ninne CRM trata dados do CRM, do Facebook e do Instagram e como solicitar a exclusão dos seus dados.",
};

export default function PrivacyPage() {
  return (
    <main className="mx-auto max-w-3xl px-6 py-12 sm:py-16">
      <header className="mb-8 border-b border-border pb-6">
        <p className="text-sm font-semibold">Ninne CRM</p>
        <h1 className="mt-3 text-3xl font-bold tracking-tight">Política de Privacidade</h1>
        <p className="mt-2 text-sm text-muted">Atualizada em 30 de novembro de 2026</p>
      </header>
      <article className="space-y-7 leading-relaxed [&_h2]:mb-2 [&_h2]:text-xl [&_h2]:font-semibold">
        <p>A Ninne CRM oferece uma plataforma para agências organizarem clientes, tarefas, mídias e aprovações. Esta política explica como tratamos os dados das pessoas que usam a plataforma ou interagem com seus recursos.</p>
        <section>
          <h2>Dados usados no CRM</h2>
          <p>Usamos dados de cadastro, como nome e e-mail, para identificar usuários e controlar o acesso. Tratamos os dados de clientes, arquivos, links, comentários e decisões de aprovação inseridos pela equipe ou pelos clientes para organizar o trabalho da agência. Usamos cookies de sessão para manter o acesso e registros de atividade para acompanhar alterações e proteger as contas.</p>
        </section>
        <section>
          <h2>Conexão com Facebook e Instagram</h2>
          <p>Quando você autoriza a conexão pela Meta, recebemos um token de acesso, o nome e o identificador da conta, as Páginas autorizadas e os identificadores e nomes de usuário das contas profissionais do Instagram vinculadas. Usamos essas informações para que a agência escolha a conta de cada cliente e consulte suas publicações no CRM. Conforme as permissões concedidas, a plataforma pode consultar legendas, mídias, datas e links das publicações.</p>
          <p className="mt-2">Você pode desconectar a conta em <strong>Integrações</strong> no CRM, se tiver permissão de gerenciamento, ou revogar a autorização nas configurações de integrações comerciais do Facebook.</p>
        </section>
        <section>
          <h2>Acesso e compartilhamento</h2>
          <p>Os dados ficam disponíveis à equipe conforme as permissões da agência. Quem recebe um link de aprovação válido pode consultar o material compartilhado nele. Usamos provedores de hospedagem, autenticação e armazenamento para operar o serviço. Quando uma integração é ativada, trocamos com o provedor, como Meta ou Google, os dados necessários para executar o recurso solicitado.</p>
        </section>
        <section>
          <h2>Por quanto tempo usamos os dados</h2>
          <p>Os critérios de conservação incluem o período de uso da conta e a necessidade de manter conteúdos, histórico de aprovações e registros de segurança. Ao analisar um pedido de exclusão, consideramos também obrigações legais de conservação aplicáveis.</p>
        </section>
        <section id="exclusao-de-dados">
          <h2>Seus direitos e como pedir a exclusão</h2>
          <p>Para consultar, corrigir ou solicitar a exclusão de dados pessoais, inclusive dados recebidos da Meta, escreva para a Ninne CRM. Informe o e-mail da sua conta e, se o pedido envolver uma rede social, o nome da Página ou o @ do Instagram. Podemos pedir informações para confirmar sua identidade e localizar os registros. Guarde sua senha e seus códigos de acesso em sigilo.</p>
          <p className="mt-3"><a className="break-all font-medium underline underline-offset-4" href="mailto:bielbarbosa187@gmail.com">bielbarbosa187@gmail.com</a></p>
        </section>
      </article>
    </main>
  );
}
