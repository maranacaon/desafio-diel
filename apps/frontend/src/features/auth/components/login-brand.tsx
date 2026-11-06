import celsiusLogo from '../../../assets/celsius-logo.svg';
import dielLogo from '../../../assets/diel-logo.svg';

export function LoginBrand() {
  return (
    <section className="login-brand flex min-h-56 flex-col justify-center px-8 py-12 text-white md:min-h-screen md:px-[20%]">
      <div>
        <p className="mb-3 text-2xl font-medium sm:text-3xl">Bem-vindo ao</p>
        <img src={celsiusLogo} alt="Celsius 360" className="h-auto w-60 max-w-full sm:w-72" />
      </div>
      <div className="mt-14 flex items-center gap-1 text-xs md:mt-40">
        <span>Powered by</span>
        <img src={dielLogo} alt="Diel Energia" className="h-4 w-auto brightness-0 invert" />
      </div>
    </section>
  );
}
