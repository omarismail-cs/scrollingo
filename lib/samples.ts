export interface Sample {
  title: string;
  language: string;
  content: string;
}

export const SAMPLE_TEXTS: Sample[] = [
  {
    title: 'El Principito (excerpt)',
    language: 'es',
    content: `Cuando yo tenía seis años vi en un libro sobre la selva virgen que se titulaba "Historias vividas", una magnífica ilustración. Representaba una serpiente boa que se tragaba a una fiera.

En el libro se afirmaba: "Las serpientes boas se tragan su presa entera, sin masticarla. Luego ya no pueden moverse y duermen los seis meses que dura su digestión."

Reflexioné mucho en ese entonces sobre las aventuras de la jungla y a mi vez logré trazar, con un lápiz de color, mi primer dibujo. Mi dibujo número 1 era de esta manera.`,
  },
  {
    title: 'Le Petit Prince (excerpt)',
    language: 'fr',
    content: `Lorsque j'avais six ans j'ai vu, une fois, une magnifique image, dans un livre sur la Forêt Vierge qui s'appelait "Histoires Vécues". Ça représentait un serpent boa qui avalait un fauve.

Voilà la copie du dessin. On disait dans le livre: "Les serpents boas avalent leur proie tout entière, sans la mâcher. Ensuite ils ne peuvent plus bouger et ils dorment pendant les six mois de leur digestion."

J'ai alors beaucoup réfléchi sur les aventures de la jungle et, à mon tour, j'ai réussi, avec un crayon de couleur, à tracer mon premier dessin.`,
  },
  {
    title: 'Der Kleine Prinz (excerpt)',
    language: 'de',
    content: `Als ich sechs Jahre alt war, sah ich einmal in einem Buch über den Urwald, das "Erlebte Geschichten" hieß, ein prächtiges Bild. Es stellte eine Riesenschlange dar, die ein Tier verschluckte.

Im Buch stand geschrieben: "Die Boas verschlucken ihre Beute als Ganzes, ohne sie zu kauen. Danach können sie sich nicht mehr rühren und schlafen sechs Monate, um zu verdauen."

Ich habe damals viel über die Dschungelabenteuer nachgedacht und auch mir ist es gelungen, mit einem Buntstift meine erste Zeichnung zu Papier zu bringen.`,
  },
];
