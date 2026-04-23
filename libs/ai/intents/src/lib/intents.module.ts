import { Module } from '@nestjs/common';
import { IntentsService } from './intents.service';
import { GuardrailsModule } from '@org/ai/guardrails';

@Module({
  imports: [GuardrailsModule],
  providers: [IntentsService],
  exports: [IntentsService],
})
export class IntentsModule {}
