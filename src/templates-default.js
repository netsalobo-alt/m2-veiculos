// Modelos padrão. Sintaxe:
//   # Título (centralizado)   ## Subtítulo   **negrito**   linha em branco = novo parágrafo
//   {{variavel}} = dado do sistema   {{assinaturas}} = bloco de assinaturas
const CONTRATO_VENDA = `# CONTRATO DE COMPRA E VENDA DE VEÍCULO

Pelo presente instrumento particular, de um lado **{{empresa.razao_social}}**, inscrita no CNPJ sob o nº {{empresa.cnpj}}, com sede em {{empresa.endereco_completo}}, doravante denominada **VENDEDORA**, e de outro lado **{{cliente.nome}}**, {{cliente.qualificacao}}, inscrito(a) no CPF/CNPJ sob o nº {{cliente.cpf_cnpj}}, residente e domiciliado(a) em {{cliente.endereco_completo}}, telefone {{cliente.telefone}}, doravante denominado(a) **COMPRADOR(A)**, têm entre si justo e contratado o seguinte:

## CLÁUSULA 1ª – DO OBJETO

A VENDEDORA vende ao(à) COMPRADOR(A) o veículo de sua propriedade com as seguintes características: **{{veiculo.descricao}}**, ano de fabricação/modelo {{veiculo.ano_fab}}/{{veiculo.ano_mod}}, cor {{veiculo.cor}}, placa {{veiculo.placa}}, RENAVAM {{veiculo.renavam}}, chassi {{veiculo.chassi}}, com {{veiculo.km}} km rodados no ato da entrega.

## CLÁUSULA 2ª – DO PREÇO E DA FORMA DE PAGAMENTO

O preço certo e ajustado para a presente venda é de **{{venda.valor}} ({{venda.valor_extenso}})**, a ser pago da seguinte forma:

{{venda.pagamentos}}

{{venda.troca}}

## CLÁUSULA 3ª – DA ENTREGA E DA TRANSFERÊNCIA

O veículo é entregue nesta data, no estado em que se encontra, tendo o(a) COMPRADOR(A) o examinado e o aceito. A partir da entrega, o(a) COMPRADOR(A) assume total responsabilidade civil e criminal pelo uso do veículo, bem como por multas, tributos e encargos posteriores a esta data. O(A) COMPRADOR(A) se obriga a efetuar a transferência de propriedade junto ao DETRAN no prazo legal de 30 (trinta) dias.

## CLÁUSULA 4ª – DA GARANTIA

A VENDEDORA concede garantia de {{venda.garantia_dias}} dias, contados da entrega, limitada a motor e câmbio, nos termos do Código de Defesa do Consumidor. A garantia não cobre itens de desgaste natural, mau uso, acidentes ou serviços realizados fora da rede indicada pela VENDEDORA.

## CLÁUSULA 5ª – DAS DECLARAÇÕES

A VENDEDORA declara que o veículo encontra-se livre e desembaraçado de quaisquer ônus, multas, alienações ou restrições judiciais e administrativas até a presente data.

## CLÁUSULA 6ª – DO FORO

Fica eleito o foro da comarca de {{empresa.foro}} para dirimir quaisquer dúvidas oriundas deste contrato.

E, por estarem assim justos e contratados, as partes assinam o presente instrumento.

{{empresa.cidade}}, {{data_extenso}}.

{{assinaturas}}`;

const RECIBO_PAGAMENTO = `# RECIBO DE PAGAMENTO

**Valor: {{venda.valor}}**

Recebemos de **{{cliente.nome}}**, CPF/CNPJ {{cliente.cpf_cnpj}}, a importância de **{{venda.valor}} ({{venda.valor_extenso}})**, referente à compra do veículo **{{veiculo.descricao}}**, ano {{veiculo.ano_fab}}/{{veiculo.ano_mod}}, placa {{veiculo.placa}}, chassi {{veiculo.chassi}}, conforme detalhamento abaixo:

{{venda.pagamentos}}

Para clareza, firmamos o presente recibo dando plena e geral quitação dos valores efetivamente recebidos.

{{empresa.cidade}}, {{data_extenso}}.

{{assinatura_empresa}}`;

const RECIBO_COMPRA = `# RECIBO DE COMPRA DE VEÍCULO

**Valor: {{compra.valor}}**

Eu, **{{fornecedor.nome}}**, CPF/CNPJ {{fornecedor.cpf_cnpj}}, RG {{fornecedor.rg}}, residente em {{fornecedor.endereco_completo}}, declaro que recebi de **{{empresa.razao_social}}**, CNPJ {{empresa.cnpj}}, a importância de **{{compra.valor}} ({{compra.valor_extenso}})**, referente à venda do veículo **{{veiculo.descricao}}**, ano {{veiculo.ano_fab}}/{{veiculo.ano_mod}}, cor {{veiculo.cor}}, placa {{veiculo.placa}}, RENAVAM {{veiculo.renavam}}, chassi {{veiculo.chassi}}, com {{veiculo.km}} km.

Declaro ainda que o veículo está livre de ônus, multas, alienações e restrições até esta data, responsabilizando-me por quaisquer débitos anteriores à data de entrega, e que entrego o documento de transferência (ATPV-e) devidamente preenchido.

{{empresa.cidade}}, {{data_extenso}}.

{{assinatura_fornecedor}}`;

const TERMO_GARANTIA = `# TERMO DE GARANTIA

A **{{empresa.razao_social}}** concede ao(à) cliente **{{cliente.nome}}**, CPF/CNPJ {{cliente.cpf_cnpj}}, garantia de **{{venda.garantia_dias}} dias** a contar de {{venda.data}}, para o veículo **{{veiculo.descricao}}**, placa {{veiculo.placa}}, chassi {{veiculo.chassi}}.

## COBERTURA

A garantia cobre defeitos de funcionamento em motor (partes internas lubrificadas) e câmbio (partes internas), mediante avaliação técnica da VENDEDORA.

## EXCLUSÕES

Não estão cobertos: itens de desgaste natural (pneus, freios, embreagem, bateria, lâmpadas, palhetas), danos por mau uso, acidentes, enchentes, alterações de características originais e serviços realizados fora da rede indicada.

## CONDIÇÕES

O(A) cliente deve realizar as revisões recomendadas e comunicar qualquer defeito imediatamente. A quilometragem na entrega é de {{veiculo.km}} km.

{{empresa.cidade}}, {{data_extenso}}.

{{assinaturas}}`;

const TERMO_ENTREGA = `# TERMO DE ENTREGA DE VEÍCULO

Declaro que recebi da **{{empresa.razao_social}}**, nesta data, o veículo **{{veiculo.descricao}}**, ano {{veiculo.ano_fab}}/{{veiculo.ano_mod}}, cor {{veiculo.cor}}, placa {{veiculo.placa}}, chassi {{veiculo.chassi}}, com {{veiculo.km}} km, em perfeito estado de conservação e funcionamento, acompanhado de manual, chave reserva (quando houver) e documentação.

A partir desta data assumo inteira responsabilidade civil e criminal pelo veículo.

{{empresa.cidade}}, {{data_extenso}}.

{{assinaturas}}`;


const CONTRATO_COMPRA = `# CONTRATO DE COMPRA DE VEÍCULO

De um lado **{{fornecedor.nome}}**, {{fornecedor.qualificacao}}, CPF/CNPJ {{fornecedor.cpf_cnpj}}, residente em {{fornecedor.endereco_completo}}, aqui chamado(a) **VENDEDOR(A)**, e de outro **{{empresa.razao_social}}**, CNPJ {{empresa.cnpj}}, com sede em {{empresa.endereco_completo}}, aqui chamada **COMPRADORA**, ajustam a compra do veículo abaixo nas seguintes condições:

## 1. VEÍCULO

**{{veiculo.descricao}}**, ano {{veiculo.ano_fab}}/{{veiculo.ano_mod}}, cor {{veiculo.cor}}, placa {{veiculo.placa}}, RENAVAM {{veiculo.renavam}}, chassi {{veiculo.chassi}}, motor {{veiculo.numero_motor}}, com {{veiculo.km}} km no ato da entrega.

## 2. PREÇO E PAGAMENTO

A COMPRADORA paga pelo veículo **{{compra.valor}} ({{compra.valor_extenso}})**, na forma: {{compra.forma}}.

## 3. ENTREGA E DOCUMENTOS

O veículo é entregue em {{compra.data}}, junto com o documento de transferência (CRV/ATPV-e) assinado e com firma reconhecida quando exigido, chave reserva e manual, quando houver.

## 4. RESPONSABILIDADES

O(A) VENDEDOR(A) declara que o veículo é de sua propriedade e está livre de ônus, alienação, restrição judicial ou administrativa, e responde por multas, tributos, débitos e quaisquer fatos ocorridos até a data da entrega, inclusive os descobertos depois. A partir da entrega, essas responsabilidades passam à COMPRADORA.

## 5. ARREPENDIMENTO

Se for constatada restrição, adulteração ou débito não informado, a COMPRADORA poderá desfazer o negócio, devolvendo o veículo, e o(a) VENDEDOR(A) restituirá os valores recebidos, corrigidos, além das despesas comprovadas.

## 6. FORO

Fica eleito o foro de {{empresa.foro}}.

{{empresa.cidade}}, {{data_extenso}}.

{{assinaturas_fornecedor}}`;

const CONTRATO_CONSIGNACAO = `# CONTRATO DE CONSIGNAÇÃO DE VEÍCULO

**{{fornecedor.nome}}**, {{fornecedor.qualificacao}}, CPF/CNPJ {{fornecedor.cpf_cnpj}}, residente em {{fornecedor.endereco_completo}}, aqui chamado(a) **CONSIGNANTE**, entrega à **{{empresa.razao_social}}**, CNPJ {{empresa.cnpj}}, aqui chamada **CONSIGNATÁRIA**, o veículo abaixo para que seja oferecido à venda em seu estabelecimento.

## 1. VEÍCULO

**{{veiculo.descricao}}**, ano {{veiculo.ano_fab}}/{{veiculo.ano_mod}}, cor {{veiculo.cor}}, placa {{veiculo.placa}}, RENAVAM {{veiculo.renavam}}, chassi {{veiculo.chassi}}, com {{veiculo.km}} km na entrada ({{compra.data}}).

## 2. VALOR E PRAZO

O CONSIGNANTE receberá **{{compra.valor}} ({{compra.valor_extenso}})** líquidos quando o veículo for vendido. A consignação vale até {{veiculo.consignado_ate}}, podendo ser renovada por escrito.

## 3. OBRIGAÇÕES

A CONSIGNATÁRIA guardará o veículo com zelo e poderá anunciá-lo e mostrá-lo a interessados. O CONSIGNANTE declara que o veículo está livre de ônus e débitos e responde por qualquer pendência anterior à entrada. Despesas de preparação só serão feitas com a autorização do CONSIGNANTE.

## 4. RETIRADA

O CONSIGNANTE pode retirar o veículo antes do prazo, avisando com antecedência e pagando as despesas autorizadas que já tenham sido feitas.

## 5. FORO

Fica eleito o foro de {{empresa.foro}}.

{{empresa.cidade}}, {{data_extenso}}.

{{assinaturas_fornecedor}}`;

const DISTRATO_VENDA = `# DISTRATO DE COMPRA E VENDA DE VEÍCULO

**{{empresa.razao_social}}**, CNPJ {{empresa.cnpj}}, com sede em {{empresa.endereco_completo}}, **VENDEDORA**, e **{{cliente.nome}}**, {{cliente.qualificacao}}, CPF/CNPJ {{cliente.cpf_cnpj}}, residente em {{cliente.endereco_completo}}, **COMPRADOR(A)**, resolvem desfazer, de comum acordo, a venda do veículo **{{veiculo.descricao}}**, ano {{veiculo.ano_fab}}/{{veiculo.ano_mod}}, placa {{veiculo.placa}}, chassi {{veiculo.chassi}}, realizada em {{venda.data}} pelo valor de {{venda.valor}}.

## 1. DEVOLUÇÃO DO VEÍCULO

O(A) COMPRADOR(A) devolve o veículo em {{distrato.data}}, às {{distrato.hora}}, com {{distrato.km}} km, no estado em que foi recebido, ressalvado o desgaste normal, junto com os documentos e acessórios entregues na venda.

## 2. VALORES

A VENDEDORA restitui ao(à) COMPRADOR(A) **{{distrato.valor_devolver}} ({{distrato.valor_devolver_extenso}})**, já descontada a multa/compensação de {{distrato.multa}}.

## 3. MOTIVO

{{distrato.motivo}}

## 4. RESPONSABILIDADES

Multas, débitos e fatos ocorridos entre a entrega e a devolução do veículo são de responsabilidade do(a) COMPRADOR(A). Com a devolução e a restituição acima, as partes dão quitação mútua quanto à venda desfeita.

{{distrato.observacoes}}

{{empresa.cidade}}, {{data_extenso}}.

{{assinaturas}}`;

const DISTRATO_ENTRADA = `# DISTRATO DE {{distrato.operacao}}

**{{empresa.razao_social}}**, CNPJ {{empresa.cnpj}}, com sede em {{empresa.endereco_completo}}, e **{{fornecedor.nome}}**, {{fornecedor.qualificacao}}, CPF/CNPJ {{fornecedor.cpf_cnpj}}, residente em {{fornecedor.endereco_completo}}, resolvem desfazer, de comum acordo, a {{distrato.operacao_minuscula}} do veículo **{{veiculo.descricao}}**, ano {{veiculo.ano_fab}}/{{veiculo.ano_mod}}, placa {{veiculo.placa}}, chassi {{veiculo.chassi}}, que entrou na loja em {{compra.data}}.

## 1. DEVOLUÇÃO DO VEÍCULO

A loja devolve o veículo a {{fornecedor.nome}} em {{distrato.data}}, às {{distrato.hora}}, com {{distrato.km}} km, junto com os documentos e acessórios recebidos na entrada.

## 2. VALORES

Valor a ser restituído à loja: **{{distrato.valor_devolver}} ({{distrato.valor_devolver_extenso}})**.

Multa ou despesas descontadas: {{distrato.multa}}.

## 3. MOTIVO

{{distrato.motivo}}

## 4. QUITAÇÃO

Cumprido o disposto acima, as partes dão quitação mútua quanto à operação desfeita.

{{distrato.observacoes}}

{{empresa.cidade}}, {{data_extenso}}.

{{assinaturas_fornecedor}}`;

const PROCURACAO = `# PROCURAÇÃO

## OUTORGANTE

**{{cliente.nome}}**, {{cliente.qualificacao}}, CPF/CNPJ {{cliente.cpf_cnpj}}, residente em {{cliente.endereco_completo}}.

## OUTORGADO(S)

{{procuracao.procuradores}}

## PODERES

Pelo presente instrumento, o(a) OUTORGANTE nomeia o(s) OUTORGADO(S) seu(s) procurador(es), {{procuracao.modo}}, com poderes para, perante o DETRAN, Renave, cartórios, repartições públicas, seguradoras e terceiros, tratar de tudo o que se refira ao veículo **{{veiculo.descricao}}**, ano {{veiculo.ano_fab}}/{{veiculo.ano_mod}}, cor {{veiculo.cor}}, placa {{veiculo.placa}}, RENAVAM {{veiculo.renavam}}, chassi {{veiculo.chassi}}: vender, transferir, assinar o documento de transferência (CRV/ATPV-e), receber valores e dar quitação, requerer segunda via de documentos, licenciar, pagar e recorrer de multas e tributos, e praticar todos os demais atos necessários a este mandato.

{{empresa.cidade}}, {{data_extenso}}.

{{assinatura_outorgante}}

{{testemunhas}}`;

const DEFAULT_TEMPLATES = [
  { nome: 'Contrato de compra e venda', tipo: 'contrato_venda', conteudo: CONTRATO_VENDA },
  { nome: 'Recibo de pagamento (venda)', tipo: 'recibo_pagamento', conteudo: RECIBO_PAGAMENTO },
  { nome: 'Recibo de compra de veículo', tipo: 'recibo_compra', conteudo: RECIBO_COMPRA },
  { nome: 'Termo de garantia', tipo: 'termo_garantia', conteudo: TERMO_GARANTIA },
  { nome: 'Termo de entrega', tipo: 'termo_entrega', conteudo: TERMO_ENTREGA },
  { nome: 'Contrato de compra (entrada)', tipo: 'contrato_compra', conteudo: CONTRATO_COMPRA },
  { nome: 'Contrato de consignação', tipo: 'contrato_consignacao', conteudo: CONTRATO_CONSIGNACAO },
  { nome: 'Distrato de venda', tipo: 'distrato_venda', conteudo: DISTRATO_VENDA },
  { nome: 'Distrato de entrada (compra ou consignação)', tipo: 'distrato_entrada', conteudo: DISTRATO_ENTRADA },
  { nome: 'Procuração do veículo', tipo: 'procuracao', conteudo: PROCURACAO },
];

module.exports = { DEFAULT_TEMPLATES };
