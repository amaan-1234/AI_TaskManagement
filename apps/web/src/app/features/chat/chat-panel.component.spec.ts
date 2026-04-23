import { TestBed, ComponentFixture } from '@angular/core/testing';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { RouterTestingModule } from '@angular/router/testing';
import { ChatPanelComponent } from './chat-panel.component';

describe('ChatPanelComponent', () => {
  let fixture: ComponentFixture<ChatPanelComponent>;
  let component: ChatPanelComponent;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ChatPanelComponent, HttpClientTestingModule, RouterTestingModule],
    }).compileComponents();

    fixture = TestBed.createComponent(ChatPanelComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should start with empty input', () => {
    expect(component.inputText).toBe('');
  });

  it('should have suggested prompts', () => {
    expect(component.suggestedPrompts.length).toBeGreaterThan(0);
  });

  it('should not send empty messages', async () => {
    component.inputText = '';
    await component.send();
    expect(component.chatService.messages().length).toBe(0);
  });

  it('should format markdown content', () => {
    const result = component.formatContent('**bold** and `code`');
    expect(result).toContain('<strong>bold</strong>');
    expect(result).toContain('<code>code</code>');
  });
});
