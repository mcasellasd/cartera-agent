# Política de seguretat

## Comunicació responsable

No obris una incidència pública amb dades de cartera, secrets o detalls d’una
explotació activa. Envia la informació al mantenidor per un canal privat i
inclou una descripció reproduïble, l’impacte, la versió afectada i una proposta
de mitigació.

## Dades sensibles

Les dades de posicions, transaccions, costos, saldos, identificadors de fulles i
credencials no poden entrar al repositori. Les dades operatives es configuren
com a secrets del proveïdor d’allotjament.

## Estat de verificació

Els tests locals, la CI, staging i producció són estats diferents. Una passada
local no implica que la configuració de Vercel o Google Sheets estigui
verificada.
