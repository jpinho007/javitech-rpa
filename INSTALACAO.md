# Como instalar o Javitech RPA

> Manual pro cliente final. Sem termo técnico.

**O que precisa instalar:** **só** o `.exe` do Javitech RPA. Não precisa instalar Node.js, navegador, nem nada extra. O instalador já vem com tudo embutido.

---

## 1) Baixar

Acesse a página de releases e baixe o arquivo `Javitech-RPA-Setup-X.Y.Z.exe` mais recente:

**https://github.com/jpinho007/javitech-rpa/releases/latest**

## 2) Instalar

Dê dois cliques no arquivo baixado.

> **Aviso do Windows:** como o instalador ainda não tem certificado digital, o Windows SmartScreen pode mostrar uma tela azul com a mensagem **"O Windows protegeu seu PC"**. Isso é normal e não significa que o app é malicioso. Para continuar:
>
> 1. Clique em **"Mais informações"**.
> 2. Clique em **"Executar mesmo assim"**.

Siga o assistente: **Avançar → Avançar → Concluir**. Por padrão, o app é instalado em:

```
%LocalAppData%\Programs\javitech-rpa\
```

E cria atalho na área de trabalho e no menu Iniciar.

## 3) Primeira execução

1. Abra o **Javitech RPA** pelo atalho.
2. No menu da esquerda, clique em **WhatsApp** → **Conectar** e escaneie o QR Code com o celular (WhatsApp → Dispositivos conectados → Conectar dispositivo).
3. (Opcional) Em **Enviar Prioridades → Configurações**, salve o **Login do Logistics** (usuário e senha). O app preenche sozinho; a verificação em duas etapas continua com você.
4. Clique em **Enviar Prioridades**. O Mercado Livre abre dentro do app: faça login na primeira vez.

A partir daí os logins ficam salvos. Nas próximas vezes o app já segue sozinho.

## 4) Configurações

Antes de mandar a primeira mensagem, abra a aba **Configurações** e ajuste:

- **Nome do contato fixo:** pra onde TODAS as mensagens vão (ex: `MEU OI`). Use o número com DDD ou o nome **exato** de um contato ou grupo.
- **Enviar direto para o motorista (opcional):** se ligar, cada motorista recebe a própria mensagem. O app usa o telefone cadastrado em **WhatsApp → Motoristas** ou, se não tiver, o contato do WhatsApp com o mesmo nome do Mercado Livre. Quem ficar sem telefone pode ser cadastrado na própria tela de conferência.

Outras opções:

- **Mínimo de pacotes residencial:** quantos pacotes uma parada residencial precisa ter pra entrar na mensagem (padrão 5).
- **Anotação "(N pacotes)":** a partir desse número aparece a anotação ao lado, ex: `26(21 pacotes)` (padrão 20).
- **Delay entre envios:** tempo de espera entre cada mensagem em milissegundos (padrão 3000 = 3 segundos). Reduzir aumenta risco de bloqueio do WhatsApp.
- **Dias de histórico:** quantos dias de histórico manter (padrão 30, máximo 90).

## 5) Como usar no dia-a-dia

1. Abra o **Javitech RPA**.
2. Clique em **Enviar Prioridades**.
3. **Entrar:** com o Mercado Livre logado o app segue sozinho (senão, faça login ao lado e clique em **Continuar**).
4. **Escolher:**
   - **Só as não enviadas:** pula as que já receberam hoje. **Zera sozinho na virada do dia.**
   - **Todas:** manda pra todas, mesmo as que já receberam hoje.
5. **Conferir:** a tabela mostra motorista, destino e situação. Clique em **Ver mensagem** pra ler o texto; desmarque quem não deve receber.
6. Clique em **Enviar**. Acompanhe a barra de progresso (dá pra trocar de tela, o envio continua).
7. No final aparece o resumo. Se algo falhar, use **Reenviar falhas**.

## 6) Histórico

Aba **Histórico** mostra o que foi enviado dividido em **Hoje / Ontem / Esta semana / Este mês**. Mantém até 30 dias (configurável). Botão "Limpar histórico" apaga tudo.

## 7) Atualizações

O app **só abre depois de verificar atualizações**. É uma trava de segurança: ninguém usa versão velha por engano.

Toda vez que você abre o Javitech RPA, aparece uma tela escura **"Verificando atualizações..."**. Aí:

1. **Se está na versão mais nova** → libera e abre normal (uns 2-5 segundos).
2. **Se tem versão nova** → tela vira **"Baixando atualização vX.Y.Z..."** com barra de progresso. Em seguida **"Aplicando atualização, reiniciando..."**. O app fecha sozinho, instala, e abre na versão nova. Você não faz nada.
3. **Se não conseguir verificar** (sem internet, GitHub fora do ar) → aparece "Não consegui verificar atualizações" com dois botões: **Tentar novamente** ou **Continuar mesmo assim**.

## 8) Onde ficam os dados

Configurações, histórico e sessão de login ficam em:

```
%APPDATA%\Javitech RPA\
```

Pra abrir essa pasta direto, vá em **Configurações → Abrir pasta de dados**.

## 9) Problemas comuns

| Sintoma | O que fazer |
|---|---|
| Windows mostra "Editor desconhecido" ao instalar | É normal sem certificado. Clique "Mais informações → Executar mesmo assim". |
| App não abre depois de instalar | Veja o log em `%APPDATA%\Javitech RPA\javitech-rpa.log` e mande pra suporte. |
| Antivírus apaga sessão de login | Adicione a pasta `%APPDATA%\Javitech RPA` como exceção. |
| WhatsApp pede QR Code toda vez | A pasta `.wa-auth` foi apagada ou o aparelho foi desvinculado no celular. Conecte de novo na tela WhatsApp. |
| Motorista "Sem telefone" na conferência | Digite o telefone na própria linha e clique em **Cadastrar**, ou cadastre em **WhatsApp → Motoristas**. |
| "O WhatsApp não está conectado" | Vá em **WhatsApp** no menu e clique em **Conectar**. |

---

Suporte: jardel.dta@gmail.com
