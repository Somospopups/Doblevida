-- ============================================================
-- DOBLEVIDA - Catalogo inicial: 8 productos oficiales
-- Idempotente: nunca duplica productos.
-- ============================================================

insert into products (name, slug, description, price, image_url, active, position, sale_mode)
values
  ('A LA MIERDA EL RESTO — Remera blanca', 'a-la-mierda-el-resto-remera-blanca', 'Remera oficial Doblevida.', 28000, 'assets/oficial-a-la-mierda-el-resto.webp', true, 1, 'preorder'),
  ('MINIVAN — Remera negra',                'minivan-remera-negra',                'Remera oficial Doblevida.', 28000, 'assets/oficial-minivan.webp',                true, 2, 'preorder'),
  ('PESADILLAS — Remera negra',             'pesadillas-remera-negra',             'Remera oficial Doblevida.', 28000, 'assets/oficial-pesadillas.webp',             true, 3, 'preorder'),
  ('RESPIRAR — Remera negra',               'respirar-remera-negra',               'Remera oficial Doblevida.', 28000, 'assets/oficial-respirar.webp',               true, 4, 'preorder'),
  ('DONDE TODO — Remera blanca',            'donde-todo-remera-blanca',            'Remera oficial Doblevida.', 28000, 'assets/oficial-donde-todo.webp',            true, 5, 'preorder'),
  ('REFLEJO — Remera negra',                'reflejo-remera-negra',                'Remera oficial Doblevida.', 28000, 'assets/oficial-reflejo.webp',                true, 6, 'preorder'),
  ('ICON DARK — Remera negra',              'icon-dark-remera-negra',              'Remera oficial Doblevida.', 28000, 'assets/oficial-icon-dark.webp',              true, 7, 'preorder'),
  ('ICON WHITE — Remera blanca',            'icon-white-remera-blanca',            'Remera oficial Doblevida.', 28000, 'assets/oficial-icon-white.webp',            true, 8, 'preorder')
on conflict (slug) do nothing;

-- ------------------------------------------------------------
-- Talles de cada producto (S, M, L, XL, 2XL, 3XL)
-- Stock inicial de referencia; en preventa no limita la venta.
-- ------------------------------------------------------------
insert into inventory (product_id, size, stock, reserved)
select p.id, s.size, s.stock, 0
  from products p
  cross join (values
    ('S', 10), ('M', 10), ('L', 10), ('XL', 8), ('2XL', 5), ('3XL', 3)
  ) as s(size, stock)
 where p.slug in (
   'a-la-mierda-el-resto-remera-blanca',
   'minivan-remera-negra',
   'pesadillas-remera-negra',
   'respirar-remera-negra',
   'donde-todo-remera-blanca',
   'reflejo-remera-negra',
   'icon-dark-remera-negra',
   'icon-white-remera-blanca'
 )
on conflict (product_id, size) do nothing;

-- ------------------------------------------------------------
-- Configuracion publica de la tienda
-- ------------------------------------------------------------
insert into store_settings (key, value) values
  ('store_data', '{
    "instagram": "https://www.instagram.com/doblevidaband/",
    "youtube": "https://www.youtube.com/@doblevidaband",
    "spotify": "https://open.spotify.com/artist/6iwfLitH78oG0P3WE8QGMb",
    "whatsapp": "",
    "phone": "",
    "email": "doblevidaband@gmail.com",
    "city": "Córdoba, Argentina",
    "legal": ""
  }'::jsonb),
  ('shipping', '{
    "pickup": true,
    "local": false,
    "national": false,
    "localPrice": 0,
    "nationalPrice": 0,
    "freeFrom": 0,
    "message": "Coordinaremos la entrega después de tu compra."
  }'::jsonb),
  ('payments', '{
    "mode": "test",
    "publicKey": ""
  }'::jsonb)
on conflict (key) do nothing;
