import { Component, OnInit } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { AuthService } from './core/services/auth.service';

@Component({
  imports: [RouterOutlet],
  selector: 'app-root',
  template: `<router-outlet />`,
  styles: [`:host { display: block; min-height: 100vh; }`],
})
export class App implements OnInit {
  constructor(private readonly auth: AuthService) {}

  ngOnInit() {
    if (this.auth.isAuthenticated()) {
      this.auth.loadProfile().subscribe({ error: () => {} });
    }
  }
}
