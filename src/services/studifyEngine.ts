import { jsPDF } from 'jspdf';
import JSZip from 'jszip';
import {
  StudifyExamBoard,
  StudifyGradeLevel,
  StudifyPaper,
  StudifyPaperSection,
  StudifyPredictorRun,
  StudifyProject,
  StudifyQuestion,
  StudifyTopicWeightage,
  loadStudifyBlob,
} from './studifyStorage';

export const PREDICTOR_DISCLAIMER =
  'Statistical Estimate Only: Generated from keyword recurrence, question-stem patterns, and mark distribution in your supplied papers. This tool does not predict or guarantee actual upcoming exam questions.';

// ============================================================================
// File Validation & PDF Text Extraction
// ============================================================================

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return 'Structured';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

export function triggerDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export async function validateUploadedBytes(
  fileName: string,
  mimeType: string,
  bytes: Uint8Array
): Promise<{ ok: boolean; kind: 'pdf' | 'image' | 'text' | 'doc'; error?: string }> {
  const lower = fileName.toLowerCase();
  if (bytes.length === 0) {
    return { ok: false, kind: 'doc', error: `"${fileName}" is empty (0 bytes).` };
  }

  if (lower.endsWith('.pdf') || mimeType === 'application/pdf') {
    const header = String.fromCharCode(...bytes.slice(0, 5));
    if (header !== '%PDF-') {
      return {
        ok: false,
        kind: 'pdf',
        error: `"${fileName}" does not have a valid %PDF header. Please upload an uncorrupted PDF.`,
      };
    }
    return { ok: true, kind: 'pdf' };
  }

  if (
    mimeType.startsWith('image/') ||
    /\.(png|jpe?g|webp|gif)$/i.test(lower)
  ) {
    const isPng = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
    const isJpg = bytes[0] === 0xff && bytes[1] === 0xd8;
    const isWebp =
      String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' &&
      String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP';
    if (!isPng && !isJpg && !isWebp && !mimeType.startsWith('image/')) {
      return { ok: false, kind: 'image', error: `"${fileName}" is not a recognized PNG/JPEG/WEBP image.` };
    }
    return { ok: true, kind: 'image' };
  }

  if (/\.(txt|md|csv|json)$/i.test(lower) || mimeType.startsWith('text/')) {
    return { ok: true, kind: 'text' };
  }

  if (/\.(docx|pptx|doc|ppt)$/i.test(lower)) {
    return { ok: true, kind: 'doc' };
  }

  return {
    ok: false,
    kind: 'doc',
    error: `Unsupported file type for "${fileName}". Upload PDF, PNG/JPG/WEBP images, TXT/MD, or DOCX/PPTX resources.`,
  };
}

let workerInitialized = false;

async function getPdfJs() {
  const pdfjsLib = await import('pdfjs-dist');
  if (!workerInitialized && typeof window !== 'undefined') {
    try {
      const workerMod = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
      pdfjsLib.GlobalWorkerOptions.workerSrc = workerMod.default;
      workerInitialized = true;
    } catch {
      // Fallback: pdfjs runs without dedicated worker URL if bundler differs
    }
  }
  return pdfjsLib;
}

export async function inspectAndExtractPdfText(
  bytes: Uint8Array,
  maxPagesToExtract = 25
): Promise<{ pageCount: number; extractedText: string }> {
  const pdfjsLib = await getPdfJs();
  const copy = new Uint8Array(bytes.slice(0));
  const loadingTask = pdfjsLib.getDocument({ data: copy });
  const pdf = await loadingTask.promise;
  const pageCount = pdf.numPages || 1;
  const limit = Math.min(pageCount, maxPagesToExtract);
  const parts: string[] = [];

  for (let p = 1; p <= limit; p += 1) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    const lineText = content.items
      .map((item) => ('str' in item ? item.str : ''))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (lineText) {
      parts.push(`[Page ${p}] ${lineText}`);
    }
  }

  await pdf.cleanup();
  return {
    pageCount,
    extractedText: parts.join('\n'),
  };
}

// ============================================================================
// Paper Text & PDF Export Helpers
// ============================================================================

export function flattenPaperToText(paper: StudifyPaper): string {
  const blocks: string[] = [paper.title, `${paper.examBoard} ${paper.grade} ${paper.subject} (${paper.year})`];
  if (paper.description) blocks.push(paper.description);
  if (paper.tags?.length) blocks.push(`Topics: ${paper.tags.join(', ')}`);

  for (const sec of paper.sections || []) {
    blocks.push(`${sec.name}: ${sec.title}`);
    for (const q of sec.questions || []) {
      const qLine = `Q${q.number}. (${q.marks} marks) ${q.text}${q.topic ? ` [Topic: ${q.topic}]` : ''}`;
      blocks.push(qLine);
      if (q.choices?.length) {
        blocks.push(q.choices.map((c) => `(${c.key}) ${c.text}`).join('  '));
      }
    }
  }

  if (paper.extractedText) {
    blocks.push(paper.extractedText);
  }
  return blocks.join('\n');
}

export function buildStructuredPaperPdfBlob(paper: StudifyPaper): Blob {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 44;
  const maxWidth = pageWidth - margin * 2;
  let y = 52;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - 48) {
      doc.addPage();
      y = 50;
    }
  };

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  const titleLines = doc.splitTextToSize(paper.title, maxWidth);
  doc.text(titleLines, margin, y);
  y += titleLines.length * 19 + 4;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(80, 90, 105);
  doc.text(
    `${paper.examBoard}  •  ${paper.grade}  •  ${paper.subject}  •  Year ${paper.year}  •  Max Marks: ${paper.totalMarks}  •  Time: ${paper.timeAllowedMinutes} mins`,
    margin,
    y
  );
  y += 14;
  doc.setDrawColor(210, 215, 225);
  doc.line(margin, y, pageWidth - margin, y);
  y += 18;
  doc.setTextColor(20, 24, 33);

  if (paper.description) {
    doc.setFontSize(10);
    const descLines = doc.splitTextToSize(paper.description, maxWidth);
    doc.text(descLines, margin, y);
    y += descLines.length * 14 + 10;
  }

  if (paper.sections && paper.sections.length > 0) {
    for (const sec of paper.sections) {
      ensureSpace(46);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(12);
      doc.text(`${sec.name} — ${sec.title} (${sec.totalMarks} Marks)`, margin, y);
      y += 16;
      if (sec.instructions) {
        doc.setFont('helvetica', 'italic');
        doc.setFontSize(9.5);
        doc.setTextColor(90, 96, 110);
        doc.text(sec.instructions, margin, y);
        y += 14;
        doc.setTextColor(20, 24, 33);
      }

      for (const q of sec.questions) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(10.5);
        const qLines = doc.splitTextToSize(`Q${q.number}. ${q.text}  [${q.marks} Marks]`, maxWidth);
        ensureSpace(qLines.length * 14 + 28);
        doc.text(qLines, margin, y);
        y += qLines.length * 14 + 4;

        if (q.choices && q.choices.length > 0) {
          doc.setFontSize(9.5);
          for (const ch of q.choices) {
            ensureSpace(14);
            doc.text(`    (${ch.key}) ${ch.text}`, margin, y);
            y += 13;
          }
        }
        if (q.formula) {
          doc.setFont('courier', 'normal');
          doc.setFontSize(9);
          doc.setTextColor(40, 90, 140);
          ensureSpace(14);
          doc.text(`    Formula Hint: ${q.formula}`, margin, y);
          doc.setTextColor(20, 24, 33);
          y += 14;
        }
        y += 6;
      }
      y += 8;
    }
  } else if (paper.extractedText) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    const lines = doc.splitTextToSize(paper.extractedText.slice(0, 18000), maxWidth);
    for (const line of lines) {
      ensureSpace(14);
      doc.text(line, margin, y);
      y += 13;
    }
  }

  return doc.output('blob');
}

export async function downloadStudifyPaper(
  paper: StudifyPaper,
  explicitUid?: string | null
): Promise<{ mode: 'blob' | 'zip' | 'generated-pdf'; fileName: string }> {
  const safeBase = paper.title.replace(/[^a-z0-9\-_]+/gi, '_').replace(/^_+|_+$/g, '') || 'Studify_Paper';

  if (paper.blobId) {
    const stored = await loadStudifyBlob(paper.blobId, explicitUid);
    if (stored) {
      const arrayBuf = stored.bytes.slice(0).buffer;
      const blob = new Blob([arrayBuf], { type: stored.mimeType || 'application/pdf' });
      const fileName = stored.fileName || paper.fileName || `${safeBase}.pdf`;
      triggerDownload(blob, fileName);
      return { mode: 'blob', fileName };
    }
  }

  if (paper.imageBlobIds && paper.imageBlobIds.length > 0) {
    const loadedPages = (
      await Promise.all(paper.imageBlobIds.map((id) => loadStudifyBlob(id, explicitUid)))
    ).filter((x): x is NonNullable<typeof x> => x !== null);

    if (loadedPages.length === 1) {
      const only = loadedPages[0];
      const blob = new Blob([only.bytes.slice(0).buffer], { type: only.mimeType || 'image/jpeg' });
      triggerDownload(blob, only.fileName || `${safeBase}_page1.jpg`);
      return { mode: 'blob', fileName: only.fileName };
    }

    if (loadedPages.length > 1) {
      const zip = new JSZip();
      loadedPages.forEach((pg, index) => {
        const ext = pg.fileName.includes('.') ? pg.fileName.split('.').pop() : 'jpg';
        zip.file(`page_${String(index + 1).padStart(2, '0')}.${ext}`, pg.bytes);
      });
      const zipBlob = await zip.generateAsync({ type: 'blob' });
      const zipName = `${safeBase}_pages.zip`;
      triggerDownload(zipBlob, zipName);
      return { mode: 'zip', fileName: zipName };
    }
  }

  const pdfBlob = buildStructuredPaperPdfBlob(paper);
  const fileName = paper.fileName || `${safeBase}.pdf`;
  triggerDownload(pdfBlob, fileName);
  return { mode: 'generated-pdf', fileName };
}

export function downloadProjectSummaryTxt(
  project: StudifyProject,
  linkedPapers: StudifyPaper[]
): void {
  const lines: string[] = [
    `STUDIFY PROJECT DOSSIER`,
    `============================================================`,
    `Title: ${project.title}`,
    `Subject: ${project.subject || 'General'} | Board: ${project.examBoard || 'N/A'} | Target: ${project.targetExam || 'N/A'}`,
    `Status: ${project.status.toUpperCase()}`,
    `Target Date: ${project.targetDate || 'Not set'}`,
    `Description: ${project.description || 'None'}`,
    ``,
    `TASKS & MILESTONES (${project.tasks.filter((t) => t.completed).length}/${project.tasks.length} completed)`,
    `------------------------------------------------------------`,
    ...(project.tasks.length
      ? project.tasks.map(
          (t) =>
            `[${t.completed ? 'x' : ' '}] (${t.priority.toUpperCase()}) ${t.title}${t.dueDate ? ` — Due ${t.dueDate}` : ''}`
        )
      : ['No tasks recorded yet.']),
    ``,
    `LINKED QUESTION PAPERS (${linkedPapers.length})`,
    `------------------------------------------------------------`,
    ...(linkedPapers.length
      ? linkedPapers.map((p) => `- ${p.title} (${p.examBoard} · ${p.grade} · ${p.year})`)
      : ['No linked question papers.']),
    ``,
    `NOTES (${project.notes.length})`,
    `------------------------------------------------------------`,
    ...(project.notes.length
      ? project.notes.flatMap((n) => [
          `## ${n.title}${n.isPinned ? ' [PINNED]' : ''}`,
          n.content,
          n.tags.length ? `Tags: ${n.tags.join(', ')}` : '',
          '',
        ])
      : ['No notes recorded yet.']),
    ``,
    `RESOURCES (${project.resources.length})`,
    `------------------------------------------------------------`,
    ...(project.resources.length
      ? project.resources.map((r) => `- [${r.type.toUpperCase()}] ${r.title}: ${r.url}${r.notes ? ` (${r.notes})` : ''}`)
      : ['No external resources saved.']),
  ];

  const safeName = project.title.replace(/[^a-z0-9\-_]+/gi, '_') || 'Studify_Project';
  triggerDownload(new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' }), `${safeName}_Summary.txt`);
}

export function downloadPredictorReportPdf(run: StudifyPredictorRun): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 44;
  const maxWidth = pageWidth - margin * 2;
  let y = 52;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - 48) {
      doc.addPage();
      y = 50;
    }
  };

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text(`Studify Exam Pattern Report — ${run.subject}`, margin, y);
  y += 18;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(75, 85, 99);
  doc.text(
    `${run.board} • ${run.grade} • ${run.targetExamName || 'Target Exam'} (${run.targetYear}) • Sources Analyzed: ${run.sourceCount}`,
    margin,
    y
  );
  y += 16;

  doc.setTextColor(180, 83, 9);
  const discLines = doc.splitTextToSize(`NOTICE: ${run.disclaimer}`, maxWidth);
  doc.text(discLines, margin, y);
  y += discLines.length * 13 + 10;

  doc.setTextColor(17, 24, 39);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(`Confidence Score: ${run.confidenceScore}/100`, margin, y);
  y += 14;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  const confLines = doc.splitTextToSize(run.confidenceExplanation, maxWidth);
  doc.text(confLines, margin, y);
  y += confLines.length * 13 + 14;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('Topic Revision Priorities', margin, y);
  y += 16;

  for (const t of run.topicWeightages) {
    ensureSpace(34);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.text(
      `• ${t.topic} — ${t.weightPercent}% (~${t.estimatedMarks} marks) [${t.priority.toUpperCase()} PRIORITY]`,
      margin,
      y
    );
    y += 13;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(75, 85, 99);
    doc.text(
      `  Appeared ${t.occurrences}x across ${t.papersAppearedIn} source(s) | Concepts: ${t.recurringConcepts.join(', ') || 'General'}`,
      margin,
      y
    );
    doc.setTextColor(17, 24, 39);
    y += 15;
  }

  y += 8;
  ensureSpace(40);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('Generated Practice Questions', margin, y);
  y += 16;

  for (const q of run.practiceQuestions) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    const lines = doc.splitTextToSize(`Q${q.number}. [${q.marks}M · ${q.topic || 'Core'}] ${q.text}`, maxWidth);
    ensureSpace(lines.length * 13 + 10);
    doc.text(lines, margin, y);
    y += lines.length * 13 + 6;
  }

  const safeSubject = run.subject.replace(/[^a-z0-9\-_]+/gi, '_') || 'Exam';
  doc.save(`Studify_Predictor_${safeSubject}_${run.targetYear}.pdf`);
}

// ============================================================================
// Statistical & NLP Exam Pattern Predictor (Zero Paid API Keys Required)
// ============================================================================

interface TopicDefinition {
  topic: string;
  keywords: string[];
}

const SUBJECT_TOPIC_LEXICONS: Record<string, TopicDefinition[]> = {
  physics: [
    { topic: 'Electrostatics & Gauss Law', keywords: ['electrostatic', 'gauss', 'dipole', 'coulomb', 'capacitor', 'dielectric', 'electric field', 'electric flux', 'potential', 'spherical shell'] },
    { topic: 'Current Electricity & Kirchhoff Laws', keywords: ['kirchhoff', 'wheatstone', 'ohm', 'resistance', 'resistivity', 'drift velocity', 'potentiometer', 'meter bridge', 'emf', 'internal resistance', 'current'] },
    { topic: 'Moving Charges & Magnetism', keywords: ['biot-savart', 'ampere', 'solenoid', 'toroid', 'lorentz', 'cyclotron', 'galvanometer', 'magnetic field', 'magnetic moment'] },
    { topic: 'Electromagnetic Induction & AC', keywords: ['faraday', 'lenz', 'motional emf', 'self inductance', 'mutual inductance', 'transformer', 'lcr', 'impedance', 'resonance', 'alternating current', 'q-factor'] },
    { topic: 'Ray & Wave Optics', keywords: ['refraction', 'lens maker', 'prism', 'microscope', 'telescope', 'huygens', 'young', 'double-slit', 'interference', 'diffraction', 'fringe width', 'polarization', 'refractive index'] },
    { topic: 'Dual Nature, Atoms & Nuclei', keywords: ['photoelectric', 'einstein', 'de broglie', 'work function', 'bohr', 'rydberg', 'binding energy', 'nuclear', 'fission', 'fusion', 'half-life'] },
    { topic: 'Semiconductors & Electronics', keywords: ['semiconductor', 'p-n junction', 'diode', 'rectifier', 'depletion layer', 'forward bias', 'reverse bias', 'zener', 'band gap', 'intrinsic', 'extrinsic'] },
    { topic: 'Mechanics, Laws of Motion & Gravitation', keywords: ['newton', 'projectile', 'momentum', 'torque', 'rotational', 'moment of inertia', 'kepler', 'gravitation', 'escape velocity', 'friction', 'circular motion'] },
    { topic: 'Thermodynamics & Kinetic Theory', keywords: ['carnot', 'isothermal', 'adiabatic', 'entropy', 'enthalpy', 'first law', 'ideal gas', 'specific heat'] },
  ],
  mathematics: [
    { topic: 'Quadratic Equations & Algebra', keywords: ['quadratic', 'discriminant', 'equal roots', 'polynomial', 'zeroes', 'factor', 'algebraic'] },
    { topic: 'Arithmetic & Geometric Progressions', keywords: ['arithmetic progression', 'ap', 'common difference', 'nth term', 'sum of first n terms', 'gp', 'geometric progression'] },
    { topic: 'Trigonometry & Heights/Distances', keywords: ['sin', 'cos', 'tan', 'sec', 'cosec', 'trigonometry', 'angle of elevation', 'angle of depression', 'identity'] },
    { topic: 'Triangles, Circles & Geometry', keywords: ['triangle', 'thales', 'proportionality', 'similarity', 'congruent', 'circle', 'tangent', 'chord', 'secant'] },
    { topic: 'Coordinate Geometry & Vectors/3D', keywords: ['coordinate', 'section formula', 'midpoint', 'skew lines', 'vector', 'dot product', 'cross product', 'direction cosines', 'plane', 'shortest distance'] },
    { topic: 'Calculus (Differentiation & Integration)', keywords: ['derivative', 'differentiation', 'integral', 'integration', 'definite integral', 'differential equation', 'maxima', 'minima', 'continuity', 'limit'] },
    { topic: 'Matrices & Determinants', keywords: ['matrix', 'matrices', 'determinant', 'adjoint', 'inverse', 'singular', 'eigen', 'cramer'] },
    { topic: 'Surface Areas, Volumes & Mensuration', keywords: ['surface area', 'volume', 'cone', 'hemisphere', 'cylinder', 'sphere', 'frustum'] },
    { topic: 'Probability & Statistics', keywords: ['probability', 'bayes', 'mean', 'median', 'mode', 'variance', 'standard deviation', 'frequency distribution', 'cumulative'] },
  ],
  chemistry: [
    { topic: 'Electrochemistry & Nernst Equation', keywords: ['nernst', 'emf', 'electrode potential', 'kohlrausch', 'conductivity', 'molar conductivity', 'galvanic', 'electrolysis', 'faraday'] },
    { topic: 'Chemical Kinetics & Solutions', keywords: ['first-order', 'first order', 'rate constant', 'half-life', 'arrhenius', 'activation energy', 'raoult', 'osmotic pressure', 'molality', 'colligative'] },
    { topic: 'd & f Block / Coordination Compounds', keywords: ['coordination', 'iupac', 'ligand', 'crystal field', 'valence bond', 'hybridization', 'lanthanoid', 'transition metal', 'magnetic'] },
    { topic: 'Aldehydes, Ketones & Organic Reactions', keywords: ['aldol', 'cannizzaro', 'esterification', 'saponification', 'ethan', 'propan', 'carboxylic', 'ketone', 'aldehyde', 'sn1', 'sn2', 'alcohol', 'phenol', 'amine'] },
    { topic: 'Chemical Bonding & Thermodynamics', keywords: ['vsepr', 'hybridisation', 'enthalpy', 'gibbs', 'entropy', 'equilibrium', 'le chatelier', 'ph', 'buffer'] },
    { topic: 'Biomolecules & Polymers', keywords: ['glucose', 'carbohydrate', 'protein', 'amino acid', 'peptide', 'nucleic acid', 'vitamin', 'polymer'] },
  ],
  biology: [
    { topic: 'Genetics & Molecular Inheritance', keywords: ['dna', 'rna', 'replication', 'transcription', 'translation', 'polymerase', 'mendel', 'chromosome', 'allele', 'operon', 'codon'] },
    { topic: 'Biotechnology & Applications', keywords: ['pcr', 'taq', 'plasmid', 'restriction', 'recombinant', 'bt cotton', 'agrobacterium', 'gel electrophoresis', 'vector'] },
    { topic: 'Cell Cycle, Mitosis & Meiosis', keywords: ['mitosis', 'meiosis', 'prophase', 'pachytene', 'crossing over', 'synapsis', 'cytokinesis', 'interphase', 'cell cycle'] },
    { topic: 'Human & Plant Physiology', keywords: ['nephron', 'urine', 'kidney', 'hormone', 'ovulation', 'luteinizing', 'photosynthesis', 'calvin', 'respiration', 'cardiac', 'synapse'] },
    { topic: 'Ecology & Biodiversity', keywords: ['ecosystem', 'trophic', 'pyramid', 'biodiversity', 'population', 'mutualism', 'succession', 'conservation'] },
  ],
  science: [
    { topic: 'Chemical Reactions, Acids & Carbon Compounds', keywords: ['redox', 'oxidized', 'reduced', 'acid', 'base', 'salt', 'ph', 'carbon', 'esterification', 'saponification', 'ethanol', 'ethanoic', 'metal'] },
    { topic: 'Life Processes, Control & Heredity', keywords: ['nephron', 'respiration', 'photosynthesis', 'digestion', 'neuron', 'reflex', 'hormone', 'mendel', 'heredity'] },
    { topic: 'Light, Electricity & Magnetic Effects', keywords: ['ohm', 'resistor', 'parallel', 'series', 'electric power', 'magnetic field', 'solenoid', 'fleming', 'mirror', 'lens', 'refraction'] },
  ],
  'computer science': [
    { topic: 'Data Structures & Algorithms', keywords: ['stack', 'queue', 'linked list', 'binary tree', 'recursion', 'sorting', 'searching', 'complexity', 'graph', 'array'] },
    { topic: 'Database Management & SQL', keywords: ['sql', 'select', 'join', 'primary key', 'foreign key', 'normalization', 'rdbms', 'group by', 'having'] },
    { topic: 'Computer Networks & Protocols', keywords: ['tcp', 'ip', 'http', 'dns', 'topology', 'router', 'firewall', 'packet', 'osi', 'bandwidth'] },
    { topic: 'Programming & OOP Concepts', keywords: ['python', 'function', 'class', 'inheritance', 'polymorphism', 'file handling', 'exception', 'loop'] },
  ],
  english: [
    { topic: 'Essay & Creative Composition', keywords: ['composition', 'essay', 'argumentative', 'descriptive', 'narrative', 'paragraph', 'words'] },
    { topic: 'Formal Letters, Notice & Email', keywords: ['formal letter', 'letter', 'notice', 'email', 'editor', 'municipal', 'application'] },
    { topic: 'Reading Comprehension & Precis', keywords: ['comprehension', 'passage', 'summary', 'precis', 'infer', 'meaning'] },
    { topic: 'Functional Grammar & Transformation', keywords: ['transformation', 'preposition', 'tense', 'active', 'passive', 'direct', 'indirect', 'no sooner', 'unless'] },
  ],
};

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'when', 'where', 'which', 'what',
  'find', 'calculate', 'prove', 'state', 'explain', 'define', 'write', 'draw', 'show', 'give',
  'between', 'two', 'one', 'each', 'all', 'are', 'was', 'were', 'has', 'have', 'had', 'not',
  'but', 'can', 'will', 'mark', 'marks', 'section', 'question', 'questions', 'using', 'following',
  'equal', 'value', 'values', 'given', 'find', 'determine', 'expression', 'also', 'both', 'than',
  'their', 'there', 'these', 'those', 'about', 'under', 'page', 'paper', 'time', 'total',
]);

export interface ExamPredictorInput {
  board: StudifyExamBoard;
  grade: StudifyGradeLevel;
  subject: string;
  targetExamName: string;
  targetYear: number;
  totalMarks: number;
  timeAllowedMinutes: number;
  papers: StudifyPaper[];
  extraPastedText?: string;
  uploadedPdfs?: Array<{ name: string; extractedText: string }>;
}

interface ExtractedQuestionSegment {
  text: string;
  marks: number;
  sourceId: string;
  sourceTitle: string;
}

function parseMarksFromSegment(segment: string): number {
  const m1 = segment.match(/\[(\d{1,2})\s*(?:marks?|m)?\]/i);
  if (m1) return Math.max(1, Math.min(20, Number(m1[1])));
  const m2 = segment.match(/\((\d{1,2})\s*(?:marks?|m)\)/i);
  if (m2) return Math.max(1, Math.min(20, Number(m2[1])));
  return segment.length > 140 ? 4 : segment.length > 80 ? 3 : 2;
}

function classifyDifficulty(text: string, marks: number): 'easy' | 'medium' | 'hard' {
  const lower = text.toLowerCase();
  if (marks >= 5 || /\b(derive|prove|evaluate|integrate|eigen|determine the shortest|calculate.*both)\b/.test(lower)) {
    return 'hard';
  }
  if (marks >= 3 || /\b(explain|distinguish|compare|numerical|calculate|sketch)\b/.test(lower)) {
    return 'medium';
  }
  return 'easy';
}

function extractConceptsFromText(text: string): string[] {
  const cleaned = text
    .toLowerCase()
    .replace(/[^a-z0-9\s\-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !STOP_WORDS.has(w) && !/^\d+$/.test(w));

  const counts = new Map<string, number>();
  for (const w of cleaned) {
    counts.set(w, (counts.get(w) || 0) + 1);
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([word]) => word.charAt(0).toUpperCase() + word.slice(1));
}

function extractSegmentsFromRawText(
  rawText: string,
  sourceId: string,
  sourceTitle: string
): ExtractedQuestionSegment[] {
  const normalized = rawText.replace(/\r/g, '\n');
  // Split by question markers or newlines
  const chunks = normalized
    .split(/\n+|(?=\bQ\.?\s*\d{1,2}[.)\s])/gi)
    .map((s) => s.replace(/^\[Page\s+\d+\]\s*/i, '').trim())
    .filter((s) => s.length >= 18);

  if (chunks.length === 0 && rawText.trim().length > 0) {
    return [
      {
        text: rawText.trim(),
        marks: 3,
        sourceId,
        sourceTitle,
      },
    ];
  }

  return chunks.map((text) => ({
    text: text.replace(/^(?:Q\.?\s*\d{1,2}[.):\s]*|\d{1,2}[.)]\s+)/i, '').trim(),
    marks: parseMarksFromSegment(text),
    sourceId,
    sourceTitle,
  }));
}

function discoverFallbackDynamicTopics(segments: ExtractedQuestionSegment[]): TopicDefinition[] {
  const bigramCounts = new Map<string, number>();
  const wordCounts = new Map<string, number>();

  for (const seg of segments) {
    const words = seg.text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 4 && !STOP_WORDS.has(w) && !/^\d+$/.test(w));

    const seenInSeg = new Set<string>();
    for (let i = 0; i < words.length; i += 1) {
      const w = words[i];
      if (!seenInSeg.has(w)) {
        wordCounts.set(w, (wordCounts.get(w) || 0) + 1);
        seenInSeg.add(w);
      }
      if (i + 1 < words.length) {
        const bg = `${words[i]} ${words[i + 1]}`;
        bigramCounts.set(bg, (bigramCounts.get(bg) || 0) + 1);
      }
    }
  }

  const topBigrams = Array.from(bigramCounts.entries())
    .filter(([, c]) => c >= 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4);

  const topWords = Array.from(wordCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6);

  const defs: TopicDefinition[] = [];
  for (const [bg] of topBigrams) {
    const label = bg
      .split(' ')
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ');
    defs.push({ topic: label, keywords: [bg, ...bg.split(' ')] });
  }
  for (const [w] of topWords) {
    if (defs.some((d) => d.keywords.includes(w))) continue;
    const label = `${w.charAt(0).toUpperCase() + w.slice(1)} Concepts`;
    defs.push({ topic: label, keywords: [w] });
    if (defs.length >= 6) break;
  }

  if (defs.length === 0) {
    defs.push({ topic: 'Core Subject Concepts', keywords: [''] });
  }
  return defs;
}

export function runExamPatternPrediction(input: ExamPredictorInput): StudifyPredictorRun {
  const allSegments: ExtractedQuestionSegment[] = [];
  const sourceNames: string[] = [];

  for (const paper of input.papers) {
    sourceNames.push(paper.title);
    let addedStructured = false;
    for (const sec of paper.sections || []) {
      for (const q of sec.questions || []) {
        addedStructured = true;
        const enriched = q.topic ? `${q.text} ${q.topic}` : q.text;
        allSegments.push({
          text: enriched,
          marks: q.marks || 3,
          sourceId: paper.id,
          sourceTitle: paper.title,
        });
      }
    }
    if (!addedStructured && paper.extractedText) {
      allSegments.push(...extractSegmentsFromRawText(paper.extractedText, paper.id, paper.title));
    } else if (!addedStructured) {
      allSegments.push(
        ...extractSegmentsFromRawText(`${paper.title} ${paper.description} ${paper.tags.join(' ')}`, paper.id, paper.title)
      );
    }
  }

  for (const up of input.uploadedPdfs || []) {
    sourceNames.push(up.name);
    if (up.extractedText.trim()) {
      allSegments.push(...extractSegmentsFromRawText(up.extractedText, `up_${up.name}`, up.name));
    }
  }

  if (input.extraPastedText && input.extraPastedText.trim().length > 0) {
    sourceNames.push('Pasted Questions / Syllabus Text');
    allSegments.push(
      ...extractSegmentsFromRawText(input.extraPastedText, 'pasted_input', 'Pasted Notes')
    );
  }

  const totalWordsAnalyzed = allSegments.reduce(
    (sum, s) => sum + s.text.trim().split(/\s+/).filter(Boolean).length,
    0
  );

  // Pick subject lexicon or build dynamic topics
  const subjKey = input.subject.trim().toLowerCase();
  const lexiconKey = Object.keys(SUBJECT_TOPIC_LEXICONS).find((k) => subjKey.includes(k));
  const baseDefs = lexiconKey ? SUBJECT_TOPIC_LEXICONS[lexiconKey] : discoverFallbackDynamicTopics(allSegments);

  interface TopicAccumulator {
    topic: string;
    occurrences: number;
    markSum: number;
    sources: Set<string>;
    matchedSegments: ExtractedQuestionSegment[];
  }

  const map = new Map<string, TopicAccumulator>();

  for (const seg of allSegments) {
    const lower = seg.text.toLowerCase();
    let bestDef: TopicDefinition | null = null;
    let bestHits = 0;

    for (const def of baseDefs) {
      let hits = 0;
      for (const kw of def.keywords) {
        if (kw && lower.includes(kw)) hits += kw.includes(' ') ? 2 : 1;
      }
      if (hits > bestHits) {
        bestHits = hits;
        bestDef = def;
      }
    }

    const bucketName = bestDef ? bestDef.topic : `General ${input.subject} Problems`;
    let acc = map.get(bucketName);
    if (!acc) {
      acc = { topic: bucketName, occurrences: 0, markSum: 0, sources: new Set(), matchedSegments: [] };
      map.set(bucketName, acc);
    }
    acc.occurrences += 1;
    acc.markSum += seg.marks || 2;
    acc.sources.add(seg.sourceId);
    acc.matchedSegments.push(seg);
  }

  // Fallback if dynamic topics are needed when subject dictionary only hit 'General'
  if (
    map.size === 1 &&
    map.has(`General ${input.subject} Problems`) &&
    allSegments.length >= 2
  ) {
    const dynDefs = discoverFallbackDynamicTopics(allSegments);
    map.clear();
    for (const seg of allSegments) {
      const lower = seg.text.toLowerCase();
      const matched = dynDefs.find((d) => d.keywords.some((kw) => kw && lower.includes(kw)));
      const bucketName = matched ? matched.topic : `Core ${input.subject} Topics`;
      let acc = map.get(bucketName);
      if (!acc) {
        acc = { topic: bucketName, occurrences: 0, markSum: 0, sources: new Set(), matchedSegments: [] };
        map.set(bucketName, acc);
      }
      acc.occurrences += 1;
      acc.markSum += seg.marks || 2;
      acc.sources.add(seg.sourceId);
      acc.matchedSegments.push(seg);
    }
  }

  const sortedAccs = Array.from(map.values()).sort(
    (a, b) => b.sources.size * 3 + b.occurrences * 2 + b.markSum - (a.sources.size * 3 + a.occurrences * 2 + a.markSum)
  );

  const totalScore = sortedAccs.reduce((s, a) => s + a.occurrences * 2 + a.markSum, 0) || 1;
  const targetTotalMarks = Math.max(20, input.totalMarks || 80);

  let rawPercentSum = 0;
  const topicWeightages: StudifyTopicWeightage[] = sortedAccs.slice(0, 8).map((acc, idx) => {
    const score = acc.occurrences * 2 + acc.markSum;
    const rawPct = Math.max(5, Math.round((score / totalScore) * 100));
    rawPercentSum += rawPct;
    const avgMarks = acc.markSum / Math.max(1, acc.occurrences);
    const combinedConceptText = acc.matchedSegments.map((s) => s.text).join(' ');
    const difficulty = classifyDifficulty(combinedConceptText, avgMarks);
    return {
      topic: acc.topic,
      weightPercent: rawPct,
      predictedQuestionCount: Math.max(1, Math.round((rawPct / 100) * Math.max(8, Math.round(targetTotalMarks / 4)))),
      estimatedMarks: Math.max(2, Math.round((rawPct / 100) * targetTotalMarks)),
      occurrences: acc.occurrences,
      papersAppearedIn: acc.sources.size,
      priority: idx < 2 || acc.sources.size >= 2 ? 'High' : idx < 5 ? 'Medium' : 'Low',
      difficulty,
      recurringConcepts: extractConceptsFromText(combinedConceptText),
    };
  });

  // Normalize percentages so they sum cleanly to 100%
  if (topicWeightages.length > 0 && rawPercentSum !== 100) {
    const scaleFactor = 100 / rawPercentSum;
    let running = 0;
    for (let i = 0; i < topicWeightages.length; i += 1) {
      if (i === topicWeightages.length - 1) {
        topicWeightages[i].weightPercent = Math.max(1, 100 - running);
      } else {
        const adj = Math.max(1, Math.round(topicWeightages[i].weightPercent * scaleFactor));
        topicWeightages[i].weightPercent = adj;
        running += adj;
      }
      topicWeightages[i].estimatedMarks = Math.max(
        1,
        Math.round((topicWeightages[i].weightPercent / 100) * targetTotalMarks)
      );
    }
  }

  // Synthesize high-signal Practice Questions directly grounded in supplied topics/stems
  const practiceQuestions: StudifyQuestion[] = [];
  let qCounter = 1;
  for (const tw of topicWeightages.slice(0, 6)) {
    const matchingAcc = sortedAccs.find((a) => a.topic === tw.topic);
    const sampleSeg = matchingAcc?.matchedSegments[0];
    const stemSnippet = sampleSeg
      ? sampleSeg.text.slice(0, 220).trim()
      : `Solve a structured ${tw.difficulty}-level examination problem on ${tw.topic}.`;

    practiceQuestions.push({
      id: `pred_q_${qCounter}`,
      number: qCounter,
      section: tw.priority === 'High' ? 'Priority Focus' : 'Revision Drill',
      marks: sampleSeg?.marks || (tw.difficulty === 'hard' ? 5 : tw.difficulty === 'medium' ? 3 : 2),
      type: tw.difficulty === 'hard' ? 'long_answer' : 'short_answer',
      topic: tw.topic,
      text:
        tw.occurrences >= 2
          ? `Recurring pattern (${tw.occurrences}x in supplied papers): ${stemSnippet}${sampleSeg && sampleSeg.text.length > 220 ? '...' : ''}`
          : `Practice drill (${tw.topic}): ${stemSnippet}${sampleSeg && sampleSeg.text.length > 220 ? '...' : ''}`,
      solutionHint: tw.recurringConcepts.length
        ? `Key concepts to revise: ${tw.recurringConcepts.join(', ')}`
        : undefined,
    });
    qCounter += 1;

    // Add an extra focused practice prompt for top 2 highest-weight topics
    if (qCounter <= 8 && tw.priority === 'High' && tw.recurringConcepts.length >= 2) {
      practiceQuestions.push({
        id: `pred_q_${qCounter}`,
        number: qCounter,
        section: 'Mock Blueprint Prompt',
        marks: tw.difficulty === 'hard' ? 5 : 3,
        type: 'long_answer',
        topic: tw.topic,
        text: `Formulate a full-step solution or derivation in ${tw.topic} connecting ${tw.recurringConcepts.slice(0, 2).join(' & ')}.`,
      });
      qCounter += 1;
    }
  }

  // Transparent Confidence Scoring derived strictly from actual analyzed material
  const srcCount = sourceNames.length;
  const qCount = allSegments.length;
  const overlapTopics = topicWeightages.filter((t) => t.papersAppearedIn >= 2 || t.occurrences >= 2).length;

  let rawConf = 18;
  rawConf += Math.min(34, srcCount * 11);
  rawConf += Math.min(26, Math.round(qCount * 1.6));
  rawConf += Math.min(14, overlapTopics * 4);
  if (totalWordsAnalyzed < 60) rawConf = Math.min(rawConf, 32);
  const confidenceScore = Math.max(15, Math.min(92, rawConf));

  const confTier =
    confidenceScore >= 70 ? 'Higher' : confidenceScore >= 45 ? 'Moderate' : 'Early / Low';
  const confidenceExplanation = `${confTier} statistical coverage (${confidenceScore}/100): Derived from ${srcCount} source document${srcCount === 1 ? '' : 's'}, ${qCount} parsed question segment${qCount === 1 ? '' : 's'}, and ${totalWordsAnalyzed.toLocaleString()} words (${overlapTopics} recurring topic cluster${overlapTopics === 1 ? '' : 's'}).${srcCount < 3 ? ' Add 2 or more past-year papers for stronger cross-year frequency comparison.' : ''}`;

  const preparationStrategy: string[] = [
    topicWeightages[0]
      ? `Prioritize "${topicWeightages[0].topic}" first — it accounted for the highest share (~${topicWeightages[0].weightPercent}%, ${topicWeightages[0].occurrences} occurrences) in your supplied papers.`
      : 'Supply at least one complete previous-year paper to establish topic rankings.',
    topicWeightages[1]
      ? `Allocate second revision block to "${topicWeightages[1].topic}" (~${topicWeightages[1].weightPercent}% estimated weightage).`
      : 'Pair multiple years of the same subject to detect cross-year recurring derivations and numericals.',
    `Timed drill target: Attempt ${practiceQuestions.length} priority prompts within ${Math.max(30, Math.round((input.timeAllowedMinutes || 180) * 0.5))} minutes before checking notes.`,
  ];

  return {
    id: `pred_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    board: input.board,
    grade: input.grade,
    subject: input.subject.trim() || 'General',
    targetExamName: input.targetExamName.trim() || `${input.board} ${input.grade}`,
    targetYear: input.targetYear || new Date().getFullYear(),
    sourceCount: srcCount,
    sourceNames,
    totalQuestionsAnalyzed: qCount,
    totalWordsAnalyzed,
    confidenceScore,
    confidenceExplanation,
    totalMarks: targetTotalMarks,
    timeAllowedMinutes: input.timeAllowedMinutes || 180,
    topicWeightages,
    practiceQuestions,
    preparationStrategy,
    disclaimer: PREDICTOR_DISCLAIMER,
    createdAt: new Date().toISOString(),
  };
}

// Re-export type convenience
export type { StudifyPaperSection };
