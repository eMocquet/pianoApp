import type { PracticeReport } from '../../exercise/practice';
import type { TempoReport } from '../../exercise/tempo-practice';
import { courseStepOf, meetsGoal, missingForGoal } from '../../learning/course';
import type { DynamicsSummary } from '../../score/dynamics';
import { updateScore } from '../../storage/library';
import { bestAccuracy, type ExerciseMode, type ScoreResult } from '../../storage/score-entry';
import { plural } from '../../text';
import { $ } from '../../ui/dom';
import { PARTIAL_TEXT, describeDynamics, formatDuration, tendency } from './score-texts';

interface ReportOptions {
  mode: ExerciseMode;
  accuracy: number;
  details: string[];
  measures: { measure: number; label: string }[];
  dynamics?: DynamicsSummary;
}

/** Fenêtre de fin de morceau ; le score d'un passage complet est gardé dans la fiche de la partition. */
export class ReportDialog {
  private readonly dialog = $<HTMLDialogElement>('report');
  /** Exercice du dernier bilan, relancé par « Recommencer ». */
  private mode: ExerciseMode = 'attente';

  constructor(
    private readonly scoreId: string,
    private readonly page: {
      /** Met une mesure ratée en boucle et relance l'exercice. */
      rework: (measure: number, mode: ExerciseMode) => void;
      restart: (mode: ExerciseMode) => void;
      /** Score enregistré. */
      recorded: () => void;
    },
  ) {
    $('report-restart').addEventListener('click', () => {
      this.close();
      this.page.restart(this.mode);
    });
    $('report-close').addEventListener('click', () => this.close());
  }

  close(): void {
    if (this.dialog.open) this.dialog.close();
  }

  showPractice(report: PracticeReport): void {
    this.open({
      mode: 'attente',
      accuracy: report.accuracy,
      details: [
        `justes du premier coup · ${plural(report.notes, 'note')}, ${plural(report.wrongs, 'fausse note', 'fausses notes')}, en ${formatDuration(report.durationMs)}`,
      ],
      measures: report.measuresToRework.map(({ measure, wrongs }) => ({ measure, label: plural(wrongs, 'fausse note', 'fausses notes') })),
      dynamics: report.dynamics,
    });
    if (report.partial) {
      $('report-best').textContent = PARTIAL_TEXT;
      return;
    }
    const { partial: _, ...result } = report;
    void this.record('attente', {
      ...result,
      dynamics: report.dynamics?.okPercent,
      measures: report.measuresToRework.map(({ measure, wrongs }) => ({ measure, errors: wrongs })),
    });
  }

  showTempo(report: TempoReport): void {
    const { stats } = report;
    this.open({
      mode: 'mesure',
      accuracy: report.accuracy,
      details: [
        `notes justes · ${plural(stats.missed, 'manquée')}, ${plural(stats.wrongs, 'fausse note', 'fausses notes')}, en ${formatDuration(report.durationMs)}`,
        `${report.onTimePercent} % à temps (${stats.onTime}) · en avance ${stats.early} · en retard ${stats.late}`,
        `${tendency(report.meanOffset)} · régularité ± ${report.spread} ms`,
      ],
      measures: report.measuresToRework.map(({ measure, problems }) => ({ measure, label: plural(problems, 'erreur') })),
      dynamics: report.dynamics,
    });
    if (report.partial) {
      $('report-best').textContent = PARTIAL_TEXT;
      return;
    }
    void this.record('mesure', {
      accuracy: report.accuracy,
      notes: stats.onTime + stats.early + stats.late,
      wrongs: stats.wrongs,
      durationMs: report.durationMs,
      onTimePercent: report.onTimePercent,
      bpm: report.bpm,
      hands: report.hands,
      measures: report.measuresToRework.map(({ measure, problems }) => ({ measure, errors: problems })),
      dynamics: report.dynamics?.okPercent,
    });
  }

  /**
   * Fenêtre de fin de morceau : pourcentage, détails et mesures à retravailler (chacune mise en boucle d'un clic, qui
   * relance l'exercice).
   */
  private open(options: ReportOptions): void {
    const { accuracy } = options;
    $('report-title').textContent = accuracy >= 95 ? 'Excellent !' : accuracy >= 80 ? 'Bien joué !' : 'Morceau terminé';
    $('report-accuracy').textContent = `${accuracy} %`;
    const details = $('report-details');
    details.replaceChildren(
      ...options.details.flatMap((line, index) => (index ? [document.createElement('br'), line] : [line])),
    );
    const dynamics = $('report-dynamics');
    dynamics.hidden = !options.dynamics;
    dynamics.textContent = options.dynamics ? describeDynamics(options.dynamics) : '';
    const measures = $('report-measures');
    measures.innerHTML = '';
    if (options.measures.length === 0) {
      measures.innerHTML = '<p>Aucune mesure à retravailler.</p>';
    } else {
      const intro = document.createElement('p');
      intro.textContent = 'Mesures à retravailler (un clic pour les mettre en boucle) :';
      measures.append(intro);
      for (const { measure, label } of options.measures.slice(0, 5)) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'rework';
        button.textContent = `Mesure ${measure} — ${label}`;
        button.addEventListener('click', () => {
          this.close();
          this.page.rework(measure, options.mode);
        });
        measures.append(button);
      }
    }
    $('report-best').textContent = '';
    $('report-replay').hidden = options.mode !== 'mesure'; // seul le mode en mesure enregistre une prise
    this.mode = options.mode;
    this.dialog.showModal();
  }

  /** Garde le score du passage dans la fiche de la partition, et dit s'il bat le meilleur précédent du même exercice. */
  private async record(mode: ExerciseMode, report: Omit<ScoreResult, 'date' | 'mode'>): Promise<void> {
    let previousBest: number | undefined;
    let courseLine = '';
    const entry = await updateScore(this.scoreId, (entry) => {
      previousBest = bestAccuracy(entry, mode);
      // Exercice du parcours par niveaux : dit s'il vient d'être acquis, ou ce qu'il manque.
      const course = mode === 'mesure' ? courseStepOf(entry) : undefined;
      if (course && !entry.results.some((result) => meetsGoal(course.step, result))) {
        courseLine = meetsGoal(course.step, { ...report, mode })
          ? ` Exercice acquis (parcours, niveau ${course.level.difficulty}) !`
          : ` ${missingForGoal(course.step, report)}`;
      }
      entry.results.push({
        date: new Date().toISOString(),
        accuracy: report.accuracy,
        notes: report.notes,
        wrongs: report.wrongs,
        durationMs: report.durationMs,
        mode,
        onTimePercent: report.onTimePercent,
        bpm: report.bpm,
        hands: report.hands,
        measures: report.measures,
        dynamics: report.dynamics,
      });
    });
    if (!entry) return;
    $('report-best').textContent =
      previousBest === undefined
        ? 'Premier passage enregistré.'
        : report.accuracy > previousBest
          ? `Nouveau record ! (précédent : ${previousBest} %)`
          : `Meilleur score : ${previousBest} %.`;
    $('report-best').textContent += courseLine;
    this.page.recorded();
  }
}
