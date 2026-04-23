import { EmbeddingsService } from '../embeddings.service';

describe('EmbeddingsService — buildEmbeddingText', () => {
  let service: EmbeddingsService;

  beforeEach(() => {
    service = { buildEmbeddingText: EmbeddingsService.prototype.buildEmbeddingText.bind({}) } as unknown as EmbeddingsService;
  });

  it('includes all provided fields', () => {
    const text = service.buildEmbeddingText({
      title: 'Fix login bug',
      description: 'OAuth redirect broken',
      category: 'Work',
      status: 'IN_PROGRESS',
      priority: 'HIGH',
      createdAt: new Date('2026-03-15'),
      dueDate: new Date('2026-04-01'),
      tags: ['bug', 'auth'],
      assignee: { name: 'Jane' },
      org: { name: 'Acme' },
      activity: [{ action: 'CREATED', details: {}, createdAt: new Date('2026-03-15') }],
    });

    expect(text).toContain('[Title]: Fix login bug');
    expect(text).toContain('[Description]: OAuth redirect broken');
    expect(text).toContain('[Category]: Work');
    expect(text).toContain('[Status]: IN_PROGRESS');
    expect(text).toContain('[Priority]: HIGH');
    expect(text).toContain('[Tags]: bug, auth');
    expect(text).toContain('[Assignee]: Jane');
    expect(text).toContain('[Org]: Acme');
  });

  it('omits empty optional fields', () => {
    const text = service.buildEmbeddingText({
      title: 'Simple task',
      status: 'TODO',
      priority: 'LOW',
      createdAt: new Date(),
      tags: [],
    });

    expect(text).not.toContain('[Description]');
    expect(text).not.toContain('[Tags]');
    expect(text).not.toContain('[Assignee]');
    expect(text).toContain('[Title]: Simple task');
  });
});
