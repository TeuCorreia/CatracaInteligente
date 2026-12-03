import { aulaDoAluno, montarAulas } from "./compartilhado/conflitos.js";
import { acharAluno } from "./rosto.js";

const horarioDaEscola = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

async function ler(db, caminho) {
  return (await db.ref(caminho).get()).val();
}

export async function decidirAcesso(db, descritor, agora = new Date()) {
  const [migrado, faciais] = await Promise.all([
    ler(db, "configuracao/biometriaMigrada"),
    ler(db, "faciais_alunos"),
  ]);
  if (migrado !== true) throw new Error("Migração da biometria pendente.");
  if (!faciais) return { motivo: "Nenhum aluno tem facial cadastrada." };
  const alunoId = acharAluno(descritor, faciais);
  if (!alunoId) return { desconhecido: true, motivo: "Rosto não reconhecido no cadastro." };

  const [aluno, vinculos] = await Promise.all([
    ler(db, `alunos/${alunoId}`),
    ler(db, `alunos_disciplinas/${alunoId}`),
  ]);
  if (aluno?.ativo !== true) return { alunoId, motivo: "Cadastro inativo." };
  const disciplinaIds = Object.keys(vinculos ?? {}).filter((id) => vinculos[id] === true);
  const semAula = { alunoId, motivo: "Você não tem aula em andamento ou começando nos próximos 30 minutos." };
  if (!disciplinaIds.length) return semAula;

  const { year, month, day, hour, minute } = Object.fromEntries(
    horarioDaEscola.formatToParts(agora).map(({ type, value }) => [type, value]),
  );
  const dia = `${year}-${month}-${day}`;
  const [turmas, disciplinas] = await Promise.all([
    db.ref("turmas").orderByChild("data").equalTo(dia).get(),
    Promise.all(disciplinaIds.map(async (id) => {
      const dados = await ler(db, `disciplinas/${id}`);
      return dados && { ...dados, id };
    })),
  ]);
  const aulas = montarAulas({
    turmas: Object.entries(turmas.val() ?? {}).map(([id, t]) => ({ ...t, id })),
    disciplinas: disciplinas.filter(Boolean),
  });
  const encontrada = aulaDoAluno(aulas, alunoId, Number(hour) * 60 + Number(minute));
  if (encontrada?.estado !== "agora") return semAula;

  const { id: turmaId, salaId } = encontrada.aula;
  const sala = salaId && await ler(db, `salas/${salaId}`);
  const numero = String(sala?.numero ?? "");
  if (!/^\d{1,8}$/.test(numero)) return { alunoId, turmaId, motivo: "A aula está sem sala cadastrada." };
  const modulo = String(sala.modulo ?? "").slice(0, 16).replace(/[^a-z0-9 -]/gi, "").trim();
  const andar = String(sala.andar ?? "");
  return {
    alunoId, turmaId,
    sala: { numero, modulo, andar: /^\d{1,2}$/.test(andar) ? andar : "" },
  };
}
