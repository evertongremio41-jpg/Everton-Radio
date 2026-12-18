import fs from 'fs';
import path from 'path';
import {cert, getApps, initializeApp} from 'firebase-admin/app';
import {getFirestore, type Firestore} from 'firebase-admin/firestore';

export type DocName = 'store' | 'channels' | 'secret';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const COLECAO = 'everton_radio';
const ARQUIVOS: Record<DocName, string> = {
  store: 'store.json',
  channels: 'channels.json',
  secret: 'session-secret.txt',
};

let firestore: Firestore | null = null;
export let storageMode: 'firestore' | 'arquivo' = 'arquivo';

const pendentes = new Map<DocName, string>();
let gravando = false;
let timer: ReturnType<typeof setTimeout> | null = null;

function dormir(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function lerDoc(nome: DocName): Promise<string | null> {
  if (firestore) {
    const snap = await firestore.collection(COLECAO).doc(nome).get();
    if (!snap.exists) return null;
    const dados = snap.data() as {json?: string} | undefined;
    return typeof dados?.json === 'string' ? dados.json : null;
  }
  try {
    const arquivo = path.join(DATA_DIR, ARQUIVOS[nome]);
    return fs.existsSync(arquivo) ? fs.readFileSync(arquivo, 'utf8') : null;
  } catch {
    return null;
  }
}

async function gravarDoc(nome: DocName, json: string) {
  if (firestore) {
    await firestore.collection(COLECAO).doc(nome).set({json, atualizadoEm: Date.now()});
    return;
  }
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, {recursive: true});
  fs.writeFileSync(path.join(DATA_DIR, ARQUIVOS[nome]), json, 'utf8');
}

export async function initStorage() {
  const bruto = process.env.FIREBASE_SERVICE_ACCOUNT?.trim();
  if (bruto) {
    try {
      const cred = JSON.parse(bruto) as Record<string, unknown>;
      if (typeof cred.private_key === 'string') {
        cred.private_key = cred.private_key.replace(/\\n/g, '\n');
      }
      if (getApps().length === 0) {
        initializeApp({credential: cert(cred as Parameters<typeof cert>[0])});
      }
      firestore = getFirestore();
      storageMode = 'firestore';
      console.log('[storage] Dados guardados no Firestore.');
    } catch (e) {
      console.error('[storage] FIREBASE_SERVICE_ACCOUNT invalido (cole o JSON inteiro da chave):', e);
    }
  }
  if (!firestore) {
    console.warn(
      '[storage] ATENCAO: usando arquivos locais. Em hospedagem sem disco os dados SOMEM quando o servidor reinicia. Configure FIREBASE_SERVICE_ACCOUNT.'
    );
  }
  try {
    return {
      store: await lerDoc('store'),
      channels: await lerDoc('channels'),
      secret: await lerDoc('secret'),
    };
  } catch (e) {
    console.error(
      '[storage] Nao consegui ler o Firestore. Confira se o Firestore Database foi criado no projeto e se a chave e desse projeto.',
      e
    );
    throw e;
  }
}

async function descarregar() {
  if (gravando) return;
  gravando = true;
  try {
    while (pendentes.size > 0) {
      const [nome, json] = pendentes.entries().next().value as [DocName, string];
      pendentes.delete(nome);
      try {
        await gravarDoc(nome, json);
      } catch (e) {
        console.error(`[storage] Falha ao gravar "${nome}":`, e);
        if (!pendentes.has(nome)) pendentes.set(nome, json);
        await dormir(3000);
      }
    }
  } finally {
    gravando = false;
  }
}

/** Grava em segundo plano; varias alteracoes seguidas viram uma unica gravacao. */
export function persist(nome: DocName, json: string) {
  pendentes.set(nome, json);
  if (!timer) {
    timer = setTimeout(() => {
      timer = null;
      void descarregar();
    }, 1500);
  }
}

export async function aguardarGravacoes() {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  const limite = Date.now() + 8000;
  while ((pendentes.size > 0 || gravando) && Date.now() < limite) {
    void descarregar();
    await dormir(100);
  }
}

for (const sinal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(sinal, () => {
    void aguardarGravacoes().finally(() => process.exit(0));
  });
}
