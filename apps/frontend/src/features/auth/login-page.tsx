import dielLogo from '../../assets/diel-logo.svg';
import { LoginBrand } from './components/login-brand';
import { LoginForm } from './components/login-form';

interface LoginPageProps {
  busy: boolean;
  error: string;
  onLogin: (email: string, password: string) => Promise<void>;
}

export function LoginPage(props: LoginPageProps) {
  return (
    <main className="grid min-h-screen bg-white md:grid-cols-[2fr_1fr]">
      <LoginBrand />
      <section className="flex min-h-[32rem] flex-col items-center px-8 py-10 md:min-h-screen md:px-12 md:py-16">
        <img src={dielLogo} alt="Diel Energia" className="h-8 w-auto" />
        <div className="flex w-full max-w-sm flex-1 items-center py-12">
          <LoginForm {...props} />
        </div>
        <footer className="text-center text-xs leading-5 text-muted">
          © {new Date().getFullYear()} Celsius 360. Todos os direitos reservados.
        </footer>
      </section>
    </main>
  );
}