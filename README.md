# Javitech RPA

Plataforma desktop pra automações operacionais (Windows).

Aplicações disponíveis:

- **Enviar Prioridades**: lê as rotas do dia no painel do Mercado Livre (Logistics, aberto dentro do app), classifica as paradas em Sacas / Place / Coleta Buyer / Comercial / Residencial e manda a mensagem no WhatsApp: tudo pra um contato fixo (ex: "MEU OI") **ou** uma mensagem por motorista.
- **Insucessos iChat**: abre o iChat dentro do app, entra sozinho com o login salvo e roda o robô de insucessos (envia ao comprador, tira o print e manda pro grupo configurado).
- **Mensagens Prontas**: manda a mesma mensagem (com `{nome}`) para vários contatos ou grupos.

A arquitetura é **Electron + Node**. O motor das RPAs roda no processo principal, a UI roda no renderer (HTML/CSS/JS puro) e os dois conversam por IPC. Os sites (Mercado Livre e iChat) são abertos dentro da janela do app (`WebContentsView`), cada um com a sua sessão salva.

### WhatsApp

Conexão direta (Baileys), sem navegador: escaneia o QR Code uma vez na tela **WhatsApp**; a sessão fica em `.wa-auth\`. Envia por **número** ou **nome exato** de contato/grupo. Na "Enviar Prioridades" com envio direto ao motorista, usa a lista de **Motoristas** (nome igual ao do Mercado Livre) e, se não achar, os contatos do WhatsApp com o mesmo nome.

---

## Documentação

- [`INSTALACAO.md`](./INSTALACAO.md) — instalação na máquina do cliente.
- [`COMO-PUBLICAR.md`](./COMO-PUBLICAR.md) — pra **você (Javitech)**: como publicar uma nova versão pra todas as máquinas instaladas.
- [`COMO-CRIAR-NOVA-RPA.md`](./COMO-CRIAR-NOVA-RPA.md) — quando quiser adicionar uma RPA nova (futuras automações).

---

## Estrutura

```
javitech-rpa/
├── package.json                <- versão, scripts, build config
├── electron/
│   ├── main.js                 <- processo principal (janela + IPC)
│   ├── preload.js              <- bridge segura main <-> renderer
│   ├── updater.js              <- electron-updater (auto-update via GitHub Releases)
│   ├── embedded-view.js        <- base dos sites abertos dentro do app
│   ├── logistics.js            <- Mercado Livre (Logistics) + preenchimento do login
│   ├── ichat.js                <- iChat + login automático + injeção do robô
│   └── credentials.js          <- usuário/senha criptografados (Windows DPAPI)
├── renderer/
│   ├── index.html              <- SPA com router em hash (templates das telas)
│   ├── styles.css              <- estilos
│   └── app.js                  <- lógica das telas
├── src/
│   ├── config.js               <- padrões + config.json do usuário (só o que mudou)
│   ├── scraper.js              <- extrai rotas do ML (Nordic state + fallback innerText)
│   ├── ml-session.js           <- detecção da tela de login do ML / autofill
│   ├── message.js              <- monta a mensagem (negrito + nome+sobrenome)
│   ├── runner.js               <- orquestrador da "Enviar Prioridades" (EventEmitter)
│   ├── send-batch.js           <- laço de envio comum (progresso, delay, abort)
│   ├── sent-today.js           <- estado diário de envios (zera ao virar dia)
│   ├── history.js              <- histórico de N dias (padrão 30)
│   ├── wa/
│   │   ├── baileys-client.js   <- conexão direta (QR, reconexão, contatos, grupos)
│   │   ├── sender.js           <- envio com nova tentativa
│   │   └── targets.js          <- telefones, destinos e lista de motoristas
│   ├── chat-preset/            <- RPA "Mensagens Prontas"
│   └── ichat/                  <- robô de insucessos + script de login do iChat
├── test/                       <- node --test (um arquivo por módulo)
├── build/                      <- ícones e customização do instalador NSIS
├── scripts/
│   └── bump-version.js         <- bump + commit + tag
└── .github/workflows/release.yml  <- CI: build + publish ao push de tag vX.Y.Z
```

---

## Modo desenvolvedor

```bash
npm install
npm test            # node --test: roda todos os test/*.test.js
npm run dev         # abre o app em modo desenvolvimento
```

Em modo dev o auto-updater fica desligado.

## Empacotar localmente (gerar .exe sem publicar)

```bash
npm run pack        # gera dist/win-unpacked/ - app pronto pra rodar sem instalar
npm run build       # gera dist/Javitech-RPA-Setup-X.Y.Z.exe (instalador NSIS)
```

## Publicar nova versão

Veja [`COMO-PUBLICAR.md`](./COMO-PUBLICAR.md) — basicamente:

```bash
npm run release          # patch (default)
```

O GitHub Actions faz o resto: build + publica no Releases. Os clientes recebem a atualização sozinha na próxima vez que abrirem o app.

---

## Onde ficam os arquivos do usuário

Em produção (app instalado), todo o estado do app fica em:

```
%APPDATA%\Javitech RPA\
├── config.json              <- só as configurações que a pessoa mudou
├── ml-credentials.json      <- login do Logistics (senha criptografada)
├── ichat-credentials.json   <- login do iChat (senha criptografada)
├── Partitions\              <- sessões dos sites abertos no app (ML e iChat)
├── .wa-auth\                <- sessão do WhatsApp (conexão direta)
├── .sent-today.json         <- IDs enviados hoje
├── .history.json            <- histórico (até 30 dias)
└── javitech-rpa.log         <- log do dia
```

Botão **"Abrir pasta de dados"** na tela de Configurações abre essa pasta.

---

## Licença

Software proprietário. Uso interno Javitech / clientes contratados.
