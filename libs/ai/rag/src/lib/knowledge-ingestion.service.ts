import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '@org/shared/utils';
import { EmbeddingsService } from '@org/ai/embeddings';
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';

const PROMPT_VERSION = 'v1.0.0';
const CHUNK_SIZE = 400;    // target tokens (~400 words)
const CHUNK_OVERLAP = 40;  // ~10% overlap in words

interface DocMeta {
  source_name: string;
  date_authored?: string;
  topic_tags: string[];
}

interface Chunk {
  text: string;
  sectionHeading?: string;
  chunkIndex: number;
}

@Injectable()
export class KnowledgeIngestionService implements OnApplicationBootstrap {
  private readonly logger = new Logger(KnowledgeIngestionService.name);
  private readonly kbDir: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly embeddings: EmbeddingsService,
    private readonly config: ConfigService,
  ) {
    this.kbDir = path.join(process.cwd(), 'knowledge-base');
  }

  async onApplicationBootstrap() {
    setImmediate(() => this.ingestAll().catch((err) =>
      this.logger.error('Knowledge base ingestion failed', err),
    ));
  }

  private parseFrontmatter(content: string): { meta: DocMeta; body: string } {
    const FM_RE = /^---\n([\s\S]*?)\n---\n/;
    const match = content.match(FM_RE);
    const meta: DocMeta = { source_name: 'Unknown', topic_tags: [] };

    if (match) {
      const fm = match[1];
      const sourceName = fm.match(/source_name:\s*(.+)/)?.[1]?.trim();
      const dateAuthored = fm.match(/date_authored:\s*(.+)/)?.[1]?.trim();
      const tagsLine = fm.match(/topic_tags:\s*\[([^\]]*)\]/)?.[1];

      if (sourceName) meta.source_name = sourceName;
      if (dateAuthored) meta.date_authored = dateAuthored;
      if (tagsLine) {
        meta.topic_tags = tagsLine.split(',').map((t) => t.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean);
      }

      return { meta, body: content.slice(match[0].length) };
    }

    return { meta, body: content };
  }

  private chunkMarkdown(body: string): Chunk[] {
    const chunks: Chunk[] = [];
    // Split on H1/H2/H3 headings to get sections
    const sections = body.split(/(?=^#{1,3}\s)/m).filter((s) => s.trim().length > 0);

    let chunkIndex = 0;
    for (const section of sections) {
      const headingMatch = section.match(/^(#{1,3})\s+(.+)/);
      const sectionHeading = headingMatch?.[2]?.trim();
      const text = section.trim();

      // Split section into word-level chunks with overlap
      const words = text.split(/\s+/);
      let start = 0;

      while (start < words.length) {
        const end = Math.min(start + CHUNK_SIZE, words.length);
        const chunkText = words.slice(start, end).join(' ').trim();
        if (chunkText.length > 20) {
          chunks.push({ text: chunkText, sectionHeading, chunkIndex: chunkIndex++ });
        }
        if (end >= words.length) break;
        start = end - CHUNK_OVERLAP;
      }
    }

    return chunks;
  }

  async ingestAll(): Promise<void> {
    if (!fs.existsSync(this.kbDir)) {
      this.logger.log(`Knowledge base directory not found at ${this.kbDir}, skipping ingestion`);
      return;
    }

    const files = fs.readdirSync(this.kbDir).filter((f) => f.endsWith('.md'));
    if (files.length === 0) return;

    this.logger.log(`Ingesting ${files.length} knowledge base file(s)`);

    for (const file of files) {
      try {
        await this.ingestFile(path.join(this.kbDir, file), file);
      } catch (err) {
        this.logger.error(`Failed to ingest ${file}`, err);
      }
    }

    this.logger.log('Knowledge base ingestion complete');
  }

  private async ingestFile(filePath: string, fileName: string): Promise<void> {
    const raw = fs.readFileSync(filePath, 'utf-8');
    const { meta, body } = this.parseFrontmatter(raw);
    const chunks = this.chunkMarkdown(body);

    // Remove stale chunks for this file (re-index on every startup to catch edits)
    await this.prisma.$executeRaw`
      DELETE FROM knowledge_embeddings WHERE source_file = ${fileName}
    `;

    // Embed in batches of 50
    const BATCH = 50;
    for (let i = 0; i < chunks.length; i += BATCH) {
      const batch = chunks.slice(i, i + BATCH);
      await Promise.all(batch.map((chunk) => this.embedChunk(fileName, meta, chunk)));
      if (i + BATCH < chunks.length) {
        await new Promise((r) => setTimeout(r, 500));
      }
    }

    this.logger.debug(`Ingested ${chunks.length} chunks from ${fileName}`);
  }

  private async embedChunk(fileName: string, meta: DocMeta, chunk: Chunk): Promise<void> {
    const contentHash = crypto.createHash('sha256').update(chunk.text).digest('hex');
    const vector = await this.embeddings.embed(chunk.text);

    await this.prisma.$executeRaw`
      INSERT INTO knowledge_embeddings
        (source_file, source_name, section_heading, date_authored, topic_tags,
         chunk_index, chunk_text, embedding, content_hash, prompt_version, updated_at)
      VALUES (
        ${fileName},
        ${meta.source_name},
        ${chunk.sectionHeading ?? null},
        ${meta.date_authored ?? null},
        ${meta.topic_tags}::text[],
        ${chunk.chunkIndex},
        ${chunk.text},
        ${JSON.stringify(vector)}::vector,
        ${contentHash},
        ${PROMPT_VERSION},
        NOW()
      )
      ON CONFLICT (source_file, chunk_index) DO UPDATE SET
        chunk_text     = EXCLUDED.chunk_text,
        embedding      = EXCLUDED.embedding,
        content_hash   = EXCLUDED.content_hash,
        prompt_version = EXCLUDED.prompt_version,
        updated_at     = NOW()
    `;
  }

  /** Retrieve top-K knowledge chunks relevant to a query. */
  async retrieve(query: string, topK = 3): Promise<Array<{ sourceName: string; sectionHeading: string | null; chunkText: string; similarity: number }>> {
    try {
      const vector = await this.embeddings.embed(query);
      const embeddingVector = JSON.stringify(vector);

      type Row = { source_name: string; section_heading: string | null; chunk_text: string; similarity: number };
      const rows = await this.prisma.$queryRaw<Row[]>`
        SELECT source_name, section_heading, chunk_text,
               1 - (embedding <=> ${embeddingVector}::vector) AS similarity
        FROM knowledge_embeddings
        WHERE 1 - (embedding <=> ${embeddingVector}::vector) >= 0.75
        ORDER BY embedding <=> ${embeddingVector}::vector
        LIMIT ${topK}
      `;

      return rows.map((r) => ({
        sourceName: r.source_name,
        sectionHeading: r.section_heading,
        chunkText: r.chunk_text,
        similarity: Number(r.similarity),
      }));
    } catch {
      return [];
    }
  }
}
