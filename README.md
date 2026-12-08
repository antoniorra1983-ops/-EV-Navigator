# EV Navigator
Prototipo personal de planificación energética y seguimiento GPS para vehículos eléctricos en Chile.

## Publicación
En Settings → Pages, elegir Deploy from a branch, main, /(root), Save. Abrir la URL que indique GitHub Pages mediante HTTPS. En iPhone, Safari → Compartir → Agregar a pantalla de inicio.

## Uso
Seleccionar origen y destino mediante el mapa o usar GPS. Busca origen y destino mediante Photon y Nominatim (ambos basados en OpenStreetMap), sin clave API. Admite calle, número, comuna separada y coordenadas. Los números no coincidentes se marcan como aproximados; ambos servicios pueden carecer de numeración. Pulsa Buscar y selecciona un resultado. Búsqueda manual, sin autocompletado, limitada a uso personal y con caché en memoria. Las direcciones se envían al proveedor; no introduzcas datos privados. Para uso público a mayor escala reemplaza el servicio por uno contratado o propio. Calcular, comparar rutas, configurar vehículo y seguir la ubicación con la pantalla activa. No operar mientras se conduce.

## Modelo y límites
OSRM (demo de uso personal, sin garantía, sin tráfico en vivo) devuelve distancia, tiempos y maniobras. Open-Meteo / Copernicus DEM entrega elevaciones del terreno, no necesariamente la calzada (puentes y túneles pueden distorsionarla). La estimación integra rodadura, aerodinámica, cambios de energía cinética, gravedad, auxiliares y regeneración limitada por potencia y SOC. Velocidades son estimadas por el motor de rutas, no límites legales. Ajustes iniciales del BYD son referenciales, no homologados. Si falta elevación se informa explícitamente y se calcula un escenario plano. GPS en primer plano solamente; no reemplaza navegación certificada. No hay conexión al vehículo ni lectura real de SOC. Se requiere conexión para mapas, rutas y elevación. No hay base de datos ni transmisión de historial a un servidor propio; las coordenadas consultadas se envían a proveedores externos. Uso personal, no comercial; para producción usar proveedores con contrato o infraestructura propia.
